#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDistribution } from "./build-distribution.mjs";
import { inspectAntigravityHooksManifest } from "./lib/agy-hooks-manifest.mjs";
import { runOfficialAgyValidateCheck } from "./lib/agy-plugin-check.mjs";
import { inspectCodexHooks, assertCodexHooks } from "./lib/codex-hook-check.mjs";
import { validateFileAgainstSchema } from "./validate-output.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(scriptDir, "..");
const CODEX_TIMEOUT_MS = 120_000;

// 扁平结构：仓库根即插件根，跳过与插件分发无关的目录
const ignoredNames = new Set([".DS_Store", ".git", ".idea", ".pi", ".spec-dev", ".worktrees", "node_modules"]);
const argv = process.argv.slice(2);
let codexValidate = false;
let agyValidate = false;
let requireAgy = false;
let repoRoot = defaultRoot;

for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (arg === "--help") {
    printUsage();
    process.exit(0);
  } else if (arg === "--codex-validate") {
    codexValidate = true;
  } else if (arg === "--agy-validate") {
    agyValidate = true;
  } else if (arg === "--require-agy") {
    requireAgy = true;
  } else if (arg === "--root") {
    if (!argv[i + 1] || argv[i + 1].startsWith("--")) {
      console.error("Missing value for --root");
      printUsage();
      process.exit(2);
    }
    repoRoot = path.resolve(argv[++i]);
  } else {
    console.error(`Unknown option: ${arg}`);
    printUsage();
    process.exit(2);
  }
}

if (requireAgy && !agyValidate) {
  console.error("--require-agy requires --agy-validate");
  printUsage();
  process.exit(2);
}

if (codexValidate && repoRoot !== defaultRoot) {
  console.error("--codex-validate cannot be combined with a non-default --root");
  printUsage();
  process.exit(2);
}

if (agyValidate && repoRoot !== defaultRoot) {
  console.error("--agy-validate cannot be combined with a non-default --root");
  printUsage();
  process.exit(2);
}

try {
  assertManifestVersionsInSync();
  assertRootPluginSchema();
  assertAntigravityPluginSchema();
  assertAntigravityHooksManifest();
  assertSkillsListedInMarketplace();
  assertNoSymlinks(repoRoot);
  console.log("Plugin package checks passed.");

  if (codexValidate) {
    await runOfficialCodexInstallCheck();
  }
  if (agyValidate) {
    runOfficialAgyValidateCheck({ repoRoot, requireAgy });
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

function printUsage() {
  console.log(`Usage: node scripts/check-plugin.mjs [--root <dir>] [--codex-validate] [--agy-validate [--require-agy]]

Verifies that the six plugin manifests share the same version and that the
plugin package contains no symlinks.

Options:
  --root <dir>       Validate the specified plugin root instead of this repository.
  --codex-validate   Install the Git distribution in isolated Codex state, then verify hooks/list and plugin/read without trusting or running hooks.
  --agy-validate     Validate and install source, portable, and git plugin distributions in isolated Antigravity state (soft-skips if agy CLI is missing).
  --require-agy      Fail instead of soft-skipping when agy CLI is not found (requires --agy-validate; mandatory in CI).`);
}

// 六份清单各自面向 Claude marketplace、Claude 插件、Codex 插件、Antigravity 插件、Agent Plugins 1.0.0 与 Pi 分发，版本号必须一致
function assertManifestVersionsInSync() {
  const versionSources = [
    {
      label: ".claude-plugin/marketplace.json (metadata.version)",
      version: readJson(path.join(repoRoot, ".claude-plugin", "marketplace.json")).metadata?.version,
    },
    {
      label: ".claude-plugin/plugin.json (version)",
      version: readJson(path.join(repoRoot, ".claude-plugin", "plugin.json")).version,
    },
    {
      label: ".codex-plugin/plugin.json (version)",
      version: readJson(path.join(repoRoot, ".codex-plugin", "plugin.json")).version,
    },
    {
      label: ".antigravity-plugin/plugin.json (version)",
      version: readJson(path.join(repoRoot, ".antigravity-plugin", "plugin.json")).version,
    },
    {
      label: "plugin.json (version, Agent plugins 1.0.0)",
      version: readJson(path.join(repoRoot, "plugin.json")).version,
    },
    {
      label: "package.json (version, pi distribution)",
      version: readJson(path.join(repoRoot, "package.json")).version,
    },
  ];

  const missing = versionSources.filter((s) => typeof s.version !== "string" || s.version === "");
  if (missing.length > 0) {
    throw new Error(`Manifest version missing:\n- ${missing.map((s) => s.label).join("\n- ")}`);
  }

  const versions = new Set(versionSources.map((s) => s.version));
  if (versions.size > 1) {
    throw new Error(
      `Manifest versions are out of sync:\n- ${versionSources
        .map((s) => `${s.label}: ${s.version}`)
        .join("\n- ")}`,
    );
  }
}

function assertRootPluginSchema() {
  const errors = validateFileAgainstSchema("agent-plugin-1.0.0", path.join(repoRoot, "plugin.json"));
  if (errors.length > 0) {
    throw new Error(
      `Root plugin.json failed agent-plugin-1.0.0 schema validation:\n${errors
        .map((e) => `- ${e.path}: expected ${e.expected}, got ${e.actual}`)
        .join("\n")}`,
    );
  }
}

function assertAntigravityPluginSchema() {
  const agyManifestPath = path.join(repoRoot, ".antigravity-plugin", "plugin.json");
  // 1. 官方原始 Schema 层
  const errors = validateFileAgainstSchema("antigravity-plugin-1.0.0", agyManifestPath);
  if (errors.length > 0) {
    throw new Error(
      `.antigravity-plugin/plugin.json failed antigravity-plugin-1.0.0 schema validation:\n${errors
        .map((e) => `- ${e.path}: expected ${e.expected}, got ${e.actual}`)
        .join("\n")}`,
    );
  }

  // 2. 通用 Marketplace 附加校验层
  const manifest = readJson(agyManifestPath);
  const problems = [];

  if (typeof manifest.name !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(manifest.name)) {
    problems.push(`name must be strict lowercase kebab-case (^[a-z0-9]+(-[a-z0-9]+)*$), got ${JSON.stringify(manifest.name)}`);
  }
  if (typeof manifest.displayName !== "string" || manifest.displayName.trim().length === 0) {
    problems.push("displayName must be a non-empty string");
  }
  if (typeof manifest.description !== "string" || manifest.description.trim().length === 0) {
    problems.push("description must be a non-empty string");
  }
  const authorOk =
    (typeof manifest.author === "string" && manifest.author.trim().length > 0) ||
    (manifest.author &&
      typeof manifest.author === "object" &&
      !Array.isArray(manifest.author) &&
      typeof manifest.author.name === "string" &&
      manifest.author.name.trim().length > 0);
  if (!authorOk) {
    problems.push("author must be a non-empty string or an object with a non-empty author.name");
  }
  if (
    !Array.isArray(manifest.suggestedPrompts) ||
    manifest.suggestedPrompts.length < 1 ||
    manifest.suggestedPrompts.length > 3 ||
    manifest.suggestedPrompts.some((p) => typeof p !== "string" || p.trim().length === 0)
  ) {
    problems.push("suggestedPrompts must be an array of 1 to 3 non-empty strings");
  }

  const logo = manifest.logo;
  if (typeof logo !== "string" || logo.trim().length === 0) {
    problems.push("logo must be a plugin-root-relative .svg path");
  } else if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(logo) || path.isAbsolute(logo) || logo.startsWith("/") || logo.startsWith("\\")) {
    problems.push(`logo must be a relative local path inside plugin root (not URL or absolute path), got ${JSON.stringify(logo)}`);
  } else if (!/\.svg$/i.test(logo)) {
    problems.push(`logo must be a local .svg file, got ${JSON.stringify(logo)}`);
  } else {
    const resolvedLogo = path.resolve(repoRoot, logo);
    const relLogo = path.relative(repoRoot, resolvedLogo);
    if (!relLogo || relLogo === ".." || relLogo.startsWith(`..${path.sep}`) || path.isAbsolute(relLogo)) {
      problems.push(`logo path must stay within plugin root (no traversal), got ${JSON.stringify(logo)}`);
    } else if (!existsSync(resolvedLogo) || !lstatSync(resolvedLogo).isFile()) {
      problems.push(`logo file does not exist: ${logo}`);
    } else {
      const svgText = readFileSync(resolvedLogo, "utf8");
      const svgTagMatch = svgText.match(/<svg\b[^>]*>/i);
      if (!svgTagMatch) {
        problems.push(`logo ${logo} must contain an <svg root element`);
      } else {
        const vbMatch = svgTagMatch[0].match(/\bviewBox\s*=\s*["']([^"']+)["']/i);
        if (!vbMatch) {
          problems.push(`logo ${logo} must define a viewBox attribute on root <svg>`);
        } else {
          const parts = vbMatch[1].trim().split(/[\s,]+/).map(Number);
          const [, , width, height] = parts;
          if (parts.length !== 4 || !parts.every(Number.isFinite) || width <= 0 || height <= 0) {
            problems.push(`logo ${logo} has invalid viewBox: ${JSON.stringify(vbMatch[1])}`);
          } else if (width !== height) {
            problems.push(`logo ${logo} must be 1:1 square (viewBox width === height), got ${width}x${height}`);
          } else if (width < 128) {
            problems.push(`logo ${logo} viewBox size must be >= 128, got ${width}x${height}`);
          }
        }
      }
    }
  }

  // 3. 本插件专属层（spec-dev）
  if (manifest.name === "spec-dev") {
    if (manifest.logo !== "assets/logo.svg") {
      problems.push(`spec-dev logo must be fixed to "assets/logo.svg", got ${JSON.stringify(manifest.logo)}`);
    }
    if (!Array.isArray(manifest.suggestedPrompts) || manifest.suggestedPrompts.length !== 3) {
      problems.push(`spec-dev suggestedPrompts must contain exactly 3 items, got ${Array.isArray(manifest.suggestedPrompts) ? manifest.suggestedPrompts.length : 0}`);
    }
  }

  if (problems.length > 0) {
    throw new Error(`.antigravity-plugin/plugin.json failed Marketplace/plugin checks:\n- ${problems.join("\n- ")}`);
  }
}

function assertAntigravityHooksManifest() {
  const result = inspectAntigravityHooksManifest(repoRoot);
  if (result.status !== "ok") {
    throw new Error(
      `Root hooks.json failed Antigravity hooks validation (${result.status}):\n- ${result.errors.join("\n- ")}`,
    );
  }
}

// Claude 侧用显式 skills[] 数组（Codex 侧用目录自动发现）；数组漏项会让 Claude 少加载或指向已删目录，
// 而无脚本拦截。校验数组与 skills/ 目录（含 SKILL.md 的子目录）双向一致。
function assertSkillsListedInMarketplace() {
  const marketplace = readJson(path.join(repoRoot, ".claude-plugin", "marketplace.json"));
  const plugin = (marketplace.plugins || []).find((p) => p.name === "spec-dev");
  if (!plugin || !Array.isArray(plugin.skills)) {
    throw new Error(".claude-plugin/marketplace.json: spec-dev plugin must declare a skills[] array");
  }
  const listed = new Set(
    plugin.skills.map((s) => path.basename(String(s).replace(/\/+$/, ""))),
  );
  const skillsDir = path.join(repoRoot, "skills");
  const onDisk = new Set(
    readdirSync(skillsDir).filter((name) => existsSync(path.join(skillsDir, name, "SKILL.md"))),
  );

  const missing = [...onDisk].filter((s) => !listed.has(s)).sort();
  const stale = [...listed].filter((s) => !onDisk.has(s)).sort();
  const problems = [];
  if (missing.length > 0) {
    problems.push(`skills present on disk but absent from marketplace.json skills[]: ${missing.join(", ")}`);
  }
  if (stale.length > 0) {
    problems.push(`marketplace.json skills[] references missing skill dirs: ${stale.join(", ")}`);
  }
  if (problems.length > 0) {
    throw new Error(`Marketplace skills[] out of sync with skills/:\n- ${problems.join("\n- ")}`);
  }
}

function assertNoSymlinks(root) {
  for (const name of readdirSync(root).sort()) {
    if (ignoredNames.has(name)) {
      continue;
    }

    const currentPath = path.join(root, name);
    const stat = lstatSync(currentPath);

    if (stat.isSymbolicLink()) {
      throw new Error(`Plugin package must not contain symlinks: ${path.relative(repoRoot, currentPath)}`);
    }

    if (stat.isDirectory()) {
      assertNoSymlinks(currentPath);
    }
  }
}

async function runOfficialCodexInstallCheck() {
  const marketplacePath = path.join(repoRoot, ".agents", "plugins", "marketplace.json");
  const pluginManifestPath = path.join(repoRoot, ".codex-plugin", "plugin.json");
  const marketplace = readJson(marketplacePath);
  const pluginManifest = readJson(pluginManifestPath);
  const marketplaceName = marketplace.name;
  const pluginName = pluginManifest.name;

  if (!marketplaceName || typeof marketplaceName !== "string") {
    throw new Error(".agents/plugins/marketplace.json must contain a string `name`");
  }
  if (!pluginName || typeof pluginName !== "string") {
    throw new Error(".codex-plugin/plugin.json must contain a string `name`");
  }

  const codexHome = mkdtempSync(path.join(os.tmpdir(), "spec-dev-codex-validate-"));
  try {
    const distribution = buildDistribution(path.join(codexHome, "distribution"), { format: "git" });
    runCodex(["plugin", "marketplace", "add", distribution], codexHome);
    runCodex(["plugin", "add", `${pluginName}@${marketplaceName}`], codexHome);
    const cache = path.join(codexHome, "plugins", "cache", marketplaceName, pluginName);
    if (!existsSync(cache)) throw new Error(`Installed plugin cache missing: ${cache}`);
    const versions = readdirSync(cache);
    if (versions.length === 0) throw new Error("Installed Codex plugin cache is empty");
    for (const version of versions) {
      if (existsSync(path.join(cache, version, ".spec-dev"))) {
        throw new Error("Installed Codex plugin contains repository .spec-dev");
      }
      if (!existsSync(path.join(cache, version, "skills", "exploring", "SKILL.md"))) {
        throw new Error("Installed Codex plugin is missing runtime skills");
      }
    }
    const pluginId = `${pluginName}@${marketplaceName}`;
    const hookFile = readJson(path.join(distribution, pluginManifest.hooks));
    const expectedEvents = Object.entries(hookFile.hooks).flatMap(([event, groups]) =>
      groups.flatMap(group => group.hooks.map(() => event[0].toLowerCase() + event.slice(1))));
    const actual = await inspectCodexHooks({
      env: { ...sanitizedEnv(), CODEX_HOME: codexHome },
      cwd: distribution,
      marketplacePath: path.join(distribution, ".agents/plugins/marketplace.json"),
      pluginName,
    });
    const count = assertCodexHooks(actual, { pluginId, expectedEvents });
    console.log(`Official Codex CLI install and hook discovery passed: ${pluginId} (${count} untrusted hooks; plugin details agree)`);
  } catch (error) {
    // Codex 未安装（ENOENT）是常见的开发机情形，不应阻断提交——软跳过并提示。
    // 网络/安装失败等 codex 确实存在却出错的情况仍作为硬错误抛出。
    if (error && error.code === "ENOENT" && error.path === "codex") {
      console.warn(
        "! Codex CLI not found on PATH; skipping --codex-validate. Install codex to enable this check, or drop --codex-validate. / 未找到 Codex CLI，跳过 --codex-validate 校验。",
      );
      return;
    }
    throw error;
  } finally {
    rmSync(codexHome, { recursive: true, force: true });
  }
}

// pre-commit 钩子环境里 git 会注入 GIT_DIR/GIT_INDEX_FILE/GIT_WORK_TREE 等变量；
// 透传给 Codex CLI 会劫持其内部 git 操作——linked worktree 下实测导致暂存区被重置、
// 产出与父提交同树的空提交。子进程环境必须剥离全部 GIT_* 变量。
function sanitizedEnv() {
  return Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
}

function runCodex(codexArgs, codexHome) {
  const result = spawnSync("codex", codexArgs, {
    cwd: repoRoot,
    encoding: "utf8",
    timeout: CODEX_TIMEOUT_MS,
    env: {
      ...sanitizedEnv(),
      CODEX_HOME: codexHome,
    },
  });

  if (result.error?.code === "ETIMEDOUT" || (result.signal && !result.error)) {
    throw new Error(
      `Official Codex CLI check timed out after ${CODEX_TIMEOUT_MS / 1000}s: codex ${codexArgs.join(" ")}`
    );
  }

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    throw new Error(`Official Codex CLI check failed: codex ${codexArgs.join(" ")}\n${output}`);
  }
}

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, "utf8"));
}
