#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "..");
const skillRoots = [
  path.join(repoRoot, "skills"),
];

function main() {
  const args = new Set(process.argv.slice(2));

  if (args.has("--help")) {
    printUsage();
    process.exit(0);
  }

  for (const arg of args) {
    if (!["--help", "--size-only"].includes(arg)) {
      console.error(`Unknown option: ${arg}`);
      printUsage();
      process.exit(2);
    }
  }

  try {
    const skills = findSkills();
    // Conservative UTF-8 byte budget, not a claim about every host's character cut.
    const sizes = skills.map((skillPath) => ({
      label: path.relative(repoRoot, skillPath),
      bytes: readFileSync(path.join(skillPath, "SKILL.md")).length,
    }));
    const oversized = sizes.filter(({ bytes }) => bytes >= 20000);
    if (oversized.length) {
      throw new Error(
        "Skill entrypoints must be under 20000 UTF-8 bytes:\n" +
          oversized.map(({ label, bytes }) => `  ${label}/SKILL.md: ${bytes} bytes`).join("\n") +
          "\nMove conditional detail into references/ and read it at the relevant step.",
      );
    }
    if (args.has("--size-only")) {
      for (const { label, bytes } of sizes) console.log(`${label}/SKILL.md: ${bytes} bytes`);
      process.exit(0);
    }
    const quickValidate = findQuickValidate();
    const python = resolvePython();

    for (const skillPath of skills) {
      const label = path.relative(repoRoot, skillPath);
      const result = spawnSync(python, [quickValidate, skillPath], {
        cwd: repoRoot,
        encoding: "utf8",
      });

      if (result.status !== 0) {
        const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
        throw new Error(`Skill validation failed for ${label}\n${output}`);
      }

      const message = result.stdout.trim();
      console.log(`Skill validation passed: ${label}${message ? ` (${message})` : ""}`);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

function printUsage() {
  console.log(`Usage: node scripts/validate-skills.mjs [--size-only]

Checks every SKILL.md is under 20000 UTF-8 bytes, then validates with skill-creator.
The byte budget is deliberately stricter than a 20000-character host limit.
--size-only runs the entrypoint budget check without Python or external validators.

Environment:
  SKILL_CREATOR_QUICK_VALIDATE   Absolute path to quick_validate.py.
  SKILL_CREATOR_HOME             Skill creator directory containing scripts/quick_validate.py.
  PYTHON                         Python executable to use; defaults to python3.`);
}

function findSkills() {
  const skills = [];

  for (const root of skillRoots) {
    if (!existsSync(root)) {
      throw new Error(`Missing skills directory: ${path.relative(repoRoot, root)}`);
    }

    for (const name of readdirSync(root).sort()) {
      if (name === ".DS_Store") {
        continue;
      }

      const skillPath = path.join(root, name);
      if (existsSync(path.join(skillPath, "SKILL.md"))) {
        skills.push(skillPath);
      }
    }
  }

  if (skills.length === 0) {
    throw new Error("No skills found to validate.");
  }

  return skills;
}

export function ensureSafeVenvDir(venvDir) {
  let stat;
  try {
    stat = lstatSync(venvDir);
  } catch (err) {
    if (err?.code === "ENOENT") return;
    throw err;
  }
  if (stat.isSymbolicLink()) {
    throw new Error(`Refusing symlinked validation venv directory: ${venvDir}`);
  }
  if (!stat.isDirectory()) {
    throw new Error(`Validation venv path is not a directory: ${venvDir}`);
  }
  if (process.platform !== "win32" && typeof process.getuid === "function") {
    if (stat.uid !== process.getuid()) {
      throw new Error(`Refusing validation venv directory not owned by current user: ${venvDir}`);
    }
    if ((stat.mode & 0o077) !== 0) {
      throw new Error(`Refusing validation venv directory with insecure permissions (expected 0700): ${venvDir}`);
    }
  }
}

export function findQuickValidate({ env = process.env, homeDir = os.homedir() } = {}) {
  const candidates = [];

  if (env.SKILL_CREATOR_QUICK_VALIDATE) {
    candidates.push(env.SKILL_CREATOR_QUICK_VALIDATE);
  }

  if (env.SKILL_CREATOR_HOME) {
    candidates.push(path.join(env.SKILL_CREATOR_HOME, "scripts", "quick_validate.py"));
  }

  const codexHome = env.CODEX_HOME || path.join(homeDir, ".codex");
  candidates.push(path.join(codexHome, "skills", ".system", "skill-creator", "scripts", "quick_validate.py"));
  candidates.push(path.join(homeDir, ".codex", "skills", ".system", "skill-creator", "scripts", "quick_validate.py"));
  candidates.push(path.join(homeDir, ".agents", "skills", "skill-creator", "scripts", "quick_validate.py"));
  candidates.push(path.join(homeDir, ".claude", "skills", "skill-creator", "scripts", "quick_validate.py"));
  candidates.push(path.join(homeDir, ".cc-switch", "skills", "skill-creator", "scripts", "quick_validate.py"));

  for (const candidate of [...new Set(candidates.map((item) => path.resolve(item)))]) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    "Cannot find skill-creator quick_validate.py. Set SKILL_CREATOR_QUICK_VALIDATE or SKILL_CREATOR_HOME.",
  );
}

function resolvePython() {
  const directPython = process.env.PYTHON || "python3";
  const directCheck = spawnSync(directPython, ["-c", "import yaml"], {
    cwd: repoRoot,
    encoding: "utf8",
  });

  if (directCheck.status === 0) {
    return directPython;
  }

  const uidTag = typeof process.getuid === "function" ? String(process.getuid()) : "user";
  const venvDir = path.join(os.tmpdir(), `spec-dev-skill-validate-venv-${uidTag}`);
  const venvPython = path.join(venvDir, process.platform === "win32" ? "Scripts/python.exe" : "bin/python");

  ensureSafeVenvDir(venvDir);
  if (!existsSync(venvPython)) {
    // 并行运行防踩踏：先在唯一临时目录建好 venv，再 rename 到共享路径。
    // rename 失败且 venvPython 已存在 = 另一进程已就位，用它的；
    // rename 失败且 venvPython 仍缺失 = 共享路径残留半成品，安全校验后清掉再重试一次。
    const staging = mkdtempSync(path.join(os.tmpdir(), "spec-dev-skill-venv-"));
    try {
      if (process.platform !== "win32") chmodSync(staging, 0o700);
      run(directPython, ["-m", "venv", staging], "create skill validation venv");
      try {
        ensureSafeVenvDir(venvDir);
        renameSync(staging, venvDir);
      } catch {
        ensureSafeVenvDir(venvDir);
        if (!existsSync(venvPython)) {
          rmSync(venvDir, { recursive: true, force: true });
          try {
            renameSync(staging, venvDir);
          } catch {
            // 并发进程刚就位；finally 会清理未移动的 staging
          }
        }
      }
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }
  ensureSafeVenvDir(venvDir);

  const venvCheck = spawnSync(venvPython, ["-c", "import yaml"], {
    cwd: repoRoot,
    encoding: "utf8",
  });

  if (venvCheck.status !== 0) {
    run(venvPython, ["-m", "pip", "install", "--quiet", "PyYAML"], "install PyYAML for skill validation");
  }

  return venvPython;
}

function run(command, args, label) {
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    encoding: "utf8",
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    throw new Error(`Failed to ${label}: ${command} ${args.join(" ")}\n${output}`);
  }
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isMainModule()) {
  main();
}
