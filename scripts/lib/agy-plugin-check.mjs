import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildDistribution } from "../build-distribution.mjs";

const DEFAULT_TIMEOUT_MS = 120_000;
const SOURCE_COPY_EXCLUDED = new Set([".git", ".worktrees", "node_modules", ".DS_Store"]);

export function isStrictSubdir(parent, target, pathImpl = path) {
  if (typeof parent !== "string" || !parent.trim() || typeof target !== "string" || !target.trim()) {
    return false;
  }
  const rel = pathImpl.relative(pathImpl.resolve(parent), pathImpl.resolve(target));
  return rel !== "" && rel !== ".." && !rel.startsWith(".." + pathImpl.sep) && !pathImpl.isAbsolute(rel);
}

function createIsolatedAgyEnv(baseEnv, isolatedHome, isolatedStateDir) {
  const cleaned = Object.fromEntries(
    Object.entries(baseEnv || process.env).filter(
      ([k]) => !/^(?:GIT_|SPEC_DEV_|HOME$|USERPROFILE$|HOMEDRIVE$|HOMEPATH$|AGY_CLI_DISABLE_AUTO_UPDATE$)/i.test(k),
    ),
  );
  const isolated = {
    ...cleaned,
    HOME: isolatedHome,
    USERPROFILE: isolatedHome,
    SPEC_DEV_SESSION_STATE_DIR: isolatedStateDir,
    AGY_CLI_DISABLE_AUTO_UPDATE: "true",
  };
  if (process.platform === "win32") {
    const parsed = path.win32.parse(path.win32.resolve(isolatedHome));
    const driveMatch = parsed.root.match(/^([A-Za-z]:)/);
    if (driveMatch) {
      isolated.HOMEDRIVE = driveMatch[1];
      isolated.HOMEPATH = path.win32.resolve(isolatedHome).slice(driveMatch[1].length) || "\\";
    }
  }
  return isolated;
}

function runAgySubprocess(agyCommand, subArgs, { env, cwd, timeoutMs = DEFAULT_TIMEOUT_MS, stage }) {
  const [bin, ...prefix] = agyCommand;
  const fullArgs = [...prefix, ...subArgs];
  const result = spawnSync(bin, fullArgs, {
    cwd,
    env,
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
  });

  if (result.error?.code === "ETIMEDOUT" || (result.signal && !result.error)) {
    throw new Error(`${stage} timed out after ${timeoutMs / 1000}s`);
  }
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    throw new Error(`${stage} failed (exit ${result.status}):\n${output}`);
  }
  return result.stdout ?? "";
}

export function probeAgyCli({ agyCommand = ["agy"], env = process.env, timeoutMs = 60_000 } = {}) {
  const probeHome = mkdtempSync(path.join(os.tmpdir(), "spec-dev-agy-probe-"));
  const probeStateDir = path.join(probeHome, ".spec-dev-state");
  const probeEnv = createIsolatedAgyEnv(env, probeHome, probeStateDir);
  try {
    const out = runAgySubprocess(agyCommand, ["--version"], {
      env: probeEnv,
      cwd: probeHome,
      timeoutMs,
      stage: "agy --version",
    });
    return { available: true, version: out.trim() };
  } catch (error) {
    if (error && error.code === "ENOENT" && (!error.path || error.path === agyCommand[0])) {
      return { available: false };
    }
    throw new Error(`agy --version probe failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    rmSync(probeHome, { recursive: true, force: true });
  }
}

export function assertAgyValidationReport(report, { expectedSkills = 13, expectedHooks = 1, format = "source" } = {}) {
  const prefix = `[${format}] agy plugin validate report`;
  if (!report || typeof report !== "object") {
    throw new Error(`${prefix} failed: expected JSON report object`);
  }

  const problems = [];
  const normalizedManifest = String(report.manifest ?? "").replace(/\\/g, "/");
  if (normalizedManifest !== ".antigravity-plugin/plugin.json") {
    problems.push(`expected manifest ".antigravity-plugin/plugin.json", got ${JSON.stringify(report.manifest)}`);
  }

  const skills = report.components?.skills;
  const hooks = report.components?.hooks;
  if (skills !== expectedSkills) {
    problems.push(`expected components.skills === ${expectedSkills}, got ${JSON.stringify(skills)}`);
  }
  if (hooks !== expectedHooks) {
    problems.push(`expected components.hooks === ${expectedHooks}, got ${JSON.stringify(hooks)}`);
  }

  const allowedWarnings =
    format === "git"
      ? new Set(["AGENTS.md", "commands", "hooks/hooks.json"])
      : new Set(["AGENTS.md", "commands", "hooks/hooks.json", "plugin.json"]);

  const ignoredWarnings = [];
  const findings = Array.isArray(report.findings) ? report.findings : [];
  for (const finding of findings) {
    const severity = String(finding?.severity ?? "").toLowerCase();
    const file = String(finding?.file ?? "").replace(/\\/g, "/");
    const message = String(finding?.message ?? "");

    if (severity === "error") {
      problems.push(`error in ${file || "(root)"}: ${message}`);
    } else if (severity === "note" && /no logo/i.test(message)) {
      problems.push(`unexpected logo note in ${file || "(root)"}: ${message}`);
    } else if (severity === "warning") {
      if (allowedWarnings.has(file)) {
        ignoredWarnings.push({ file, message });
      } else {
        problems.push(`unexpected warning in ${file || "(root)"}: ${message}`);
      }
    }
  }

  if (problems.length > 0) {
    throw new Error(`${prefix} failed:\n- ${problems.join("\n- ")}`);
  }

  return { skills, hooks, ignoredWarnings };
}

export function runAgyValidate(targetDir, { agyCommand = ["agy"], env = process.env, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const raw = runAgySubprocess(agyCommand, ["plugin", "validate", targetDir, "--json"], {
    env,
    cwd: targetDir,
    timeoutMs,
    stage: `agy plugin validate ${targetDir}`,
  });
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `agy plugin validate returned invalid JSON: ${error instanceof Error ? error.message : String(error)}\n${raw}`,
    );
  }
}

function initSessionTestRepo(repoDir, cleanEnv) {
  const runGit = (args) => {
    const res = spawnSync("git", args, { cwd: repoDir, env: cleanEnv, encoding: "utf8" });
    if (res.error) throw res.error;
    if (res.status !== 0) {
      throw new Error(`git ${args.join(" ")} failed:\n${res.stderr || res.stdout}`);
    }
  };
  runGit(["init", "-q", "-b", "main"]);
  const specRel = ".spec-dev/demo/spec/demo-design.md";
  const specPath = path.join(repoDir, specRel);
  mkdirSync(path.dirname(specPath), { recursive: true });
  writeFileSync(specPath, "---\nspec_dev:\n  status: active\n  covers: [src/**]\n---\n# Demo\n");
  runGit(["add", "--", specRel]);
}

export function installAndVerifyAgyPlugin(
  targetDir,
  {
    expectedVersion,
    expectedSkills,
    expectedHookGroups = ["spec-dev-session"],
    forbidLeakedPaths = [],
    isolatedHome,
    isolatedStateDir,
    agyCommand = ["agy"],
    env = process.env,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    realpathImpl = realpathSync,
    pathImpl = path,
  } = {},
) {
  const ownIsolation = !isolatedHome;
  const effectiveHome = isolatedHome || mkdtempSync(path.join(os.tmpdir(), "spec-dev-agy-home-"));
  const effectiveStateDir = isolatedStateDir || path.join(effectiveHome, ".spec-dev-state");
  const formEnv = createIsolatedAgyEnv(env, effectiveHome, effectiveStateDir);
  const testRepoDir = mkdtempSync(path.join(os.tmpdir(), "spec-dev-agy-repo-"));

  try {
    runAgySubprocess(agyCommand, ["plugin", "install", targetDir], {
      env: formEnv,
      cwd: effectiveHome,
      timeoutMs,
      stage: `agy plugin install ${targetDir}`,
    });

    const listRaw = runAgySubprocess(agyCommand, ["plugin", "list", "--json"], {
      env: formEnv,
      cwd: effectiveHome,
      timeoutMs,
      stage: "agy plugin list --json",
    });

    let list;
    try {
      list = JSON.parse(listRaw);
    } catch (error) {
      throw new Error(`agy plugin list --json returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }

    if (!Array.isArray(list) || list.length !== 1) {
      throw new Error(`agy plugin list --json must contain exactly 1 plugin entry, got length ${Array.isArray(list) ? list.length : typeof list}`);
    }

    const entry = list[0];
    if (entry.name !== "spec-dev") {
      throw new Error(`Expected installed plugin name "spec-dev", got ${JSON.stringify(entry.name)}`);
    }
    if (expectedVersion && entry.version !== expectedVersion) {
      throw new Error(`Expected installed plugin version ${JSON.stringify(expectedVersion)}, got ${JSON.stringify(entry.version)}`);
    }
    if (entry.enabled !== true) {
      throw new Error(`Expected installed plugin enabled === true, got ${JSON.stringify(entry.enabled)}`);
    }
    if (typeof entry.path !== "string" || !entry.path.trim()) {
      throw new Error(`Installed plugin entry missing valid path: ${JSON.stringify(entry.path)}`);
    }

    const realHome = realpathImpl(effectiveHome);
    const realInstall = realpathImpl(entry.path);
    if (!isStrictSubdir(realHome, realInstall, pathImpl)) {
      throw new Error(`Installed plugin path is outside isolated HOME: ${realInstall} (HOME=${realHome})`);
    }

    const actualSkills = Array.isArray(entry.skills) ? [...entry.skills].sort() : [];
    const wantSkills = [...(expectedSkills || [])].sort();
    if (JSON.stringify(actualSkills) !== JSON.stringify(wantSkills)) {
      throw new Error(`Installed skills mismatch.\nExpected (${wantSkills.length}): ${wantSkills.join(", ")}\nActual (${actualSkills.length}): ${actualSkills.join(", ")}`);
    }

    const actualHooks = Array.isArray(entry.hooks) ? [...entry.hooks].sort() : [];
    const wantHooks = [...expectedHookGroups].sort();
    if (JSON.stringify(actualHooks) !== JSON.stringify(wantHooks)) {
      throw new Error(`Installed hooks mismatch. Expected: ${JSON.stringify(wantHooks)}, got: ${JSON.stringify(actualHooks)}`);
    }

    for (const rel of forbidLeakedPaths) {
      if (existsSync(path.join(entry.path, rel))) {
        throw new Error(`Installed plugin leaked forbidden repository path: ${rel}`);
      }
    }

    // 实跑安装后的 hooks.json SessionStart 命令（以安装目录为 cwd，使用同一隔离环境）
    const hooksFile = path.join(entry.path, "hooks.json");
    if (!existsSync(hooksFile)) {
      throw new Error(`Installed plugin missing hooks.json at ${hooksFile}`);
    }
    const hooksConfig = JSON.parse(readFileSync(hooksFile, "utf8"));
    const sessionCommand = hooksConfig?.["spec-dev-session"]?.SessionStart?.[0]?.command;
    if (typeof sessionCommand !== "string" || !sessionCommand.trim()) {
      throw new Error(`Installed hooks.json missing spec-dev-session SessionStart command`);
    }

    initSessionTestRepo(testRepoDir, formEnv);
    const convId = `agy-verify-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const sessionRes = spawnSync(sessionCommand, {
      shell: true,
      cwd: entry.path,
      env: formEnv,
      encoding: "utf8",
      timeout: timeoutMs,
      input: JSON.stringify({
        hookEventName: "SessionStart",
        conversationId: convId,
        cwd: testRepoDir,
        workspacePaths: [testRepoDir],
      }),
    });
    if (sessionRes.error) {
      throw new Error(`Installed SessionStart hook failed to launch: ${sessionRes.error.message}`);
    }
    if (sessionRes.status !== 0) {
      throw new Error(`Installed SessionStart hook exited ${sessionRes.status}:\n${sessionRes.stderr || sessionRes.stdout}`);
    }
    let sessionJson;
    try {
      sessionJson = JSON.parse(sessionRes.stdout);
    } catch (error) {
      throw new Error(
        `Installed SessionStart hook returned invalid JSON: ${error instanceof Error ? error.message : String(error)}\nstdout: ${sessionRes.stdout}`,
      );
    }
    const msg = sessionJson?.injectSteps?.[0]?.systemMessage?.systemMessage;
    if (typeof msg !== "string" || !msg.includes("1 spec(s): 1 active")) {
      throw new Error(`Installed SessionStart hook output missing expected active spec context: ${sessionRes.stdout}`);
    }

    return { installDir: entry.path, skills: actualSkills, hooks: actualHooks };
  } finally {
    rmSync(testRepoDir, { recursive: true, force: true });
    if (ownIsolation) {
      rmSync(effectiveHome, { recursive: true, force: true });
    }
  }
}

export function runOfficialAgyValidateCheck({
  repoRoot,
  requireAgy = false,
  agyCommand = ["agy"],
  buildDistributionFn = buildDistribution,
  env = process.env,
  log = console.log,
  cleanupFn,
} = {}) {
  const probe = probeAgyCli({ agyCommand, env });
  if (!probe.available) {
    if (requireAgy) {
      throw new Error(
        "Antigravity CLI (agy) not found on PATH (--require-agy enabled). Install agy CLI or remove --require-agy for local runs. / 未找到 Antigravity CLI (agy)，且启用了 --require-agy 强制校验。",
      );
    }
    console.warn(
      "! Antigravity CLI (agy) not found on PATH; skipping --agy-validate. Install agy to enable this check, or pass --require-agy in CI. / 未找到 Antigravity CLI (agy)，跳过 --agy-validate 校验。",
    );
    return { skipped: true };
  }

  const agyManifest = JSON.parse(readFileSync(path.join(repoRoot, ".antigravity-plugin", "plugin.json"), "utf8"));
  const expectedVersion = agyManifest.version;
  const skillsDir = path.join(repoRoot, "skills");
  const expectedSkills = readdirSync(skillsDir)
    .filter((name) => existsSync(path.join(skillsDir, name, "SKILL.md")))
    .sort();

  const workDir = mkdtempSync(path.join(os.tmpdir(), "spec-dev-agy-validate-"));
  const defaultCleanup = (dir) => rmSync(dir, { recursive: true, force: true });
  let summary = "";

  try {
    const sourceCopy = path.join(workDir, "source-copy");
    cpSync(repoRoot, sourceCopy, {
      recursive: true,
      filter: (srcPath) => !SOURCE_COPY_EXCLUDED.has(path.basename(srcPath)),
    });

    const portableDir = buildDistributionFn(path.join(workDir, "portable"), { format: "portable", env });
    const gitDir = buildDistributionFn(path.join(workDir, "git"), { format: "git", env });

    const targets = [
      { format: "source", validateDir: repoRoot, installDir: sourceCopy, forbidLeakedPaths: [] },
      { format: "portable", validateDir: portableDir, installDir: portableDir, forbidLeakedPaths: [".spec-dev", "scripts/tests"] },
      { format: "git", validateDir: gitDir, installDir: gitDir, forbidLeakedPaths: [".spec-dev", "scripts/tests"] },
    ];

    for (const target of targets) {
      const formHome = path.join(workDir, `home-${target.format}`);
      const formStateDir = path.join(workDir, `state-${target.format}`);
      mkdirSync(formHome, { recursive: true });
      const formEnv = createIsolatedAgyEnv(env, formHome, formStateDir);

      const report = runAgyValidate(target.validateDir, { agyCommand, env: formEnv });
      assertAgyValidationReport(report, {
        expectedSkills: expectedSkills.length,
        expectedHooks: 1,
        format: target.format,
      });

      installAndVerifyAgyPlugin(target.installDir, {
        expectedVersion,
        expectedSkills,
        expectedHookGroups: ["spec-dev-session"],
        forbidLeakedPaths: target.forbidLeakedPaths,
        isolatedHome: formHome,
        isolatedStateDir: formStateDir,
        agyCommand,
        env: formEnv,
      });
    }

    summary = `Official Antigravity CLI validation passed (agy ${probe.version || "unknown"}): source, portable, git (${expectedSkills.length} skills, 1 hook group [spec-dev-session], isolated install & SessionStart verified)`;
  } finally {
    (cleanupFn ?? defaultCleanup)(workDir);
  }

  log(summary);
  return { skipped: false, summary };
}
