import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDistribution, resolveWindowsNpm, resolveWindowsTar } from "../build-distribution.mjs";
import {
  isStrictSubdir,
  probeAgyCli,
  assertAgyValidationReport,
  runAgyValidate,
  installAndVerifyAgyPlugin,
  runOfficialAgyValidateCheck,
} from "../lib/agy-plugin-check.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const checkPluginScript = path.join(root, "scripts/check-plugin.mjs");
const pkgVersion = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version;
const codexMarketplaceName = JSON.parse(readFileSync(path.join(root, ".agents/plugins/marketplace.json"), "utf8")).name;
const EXPECTED_SKILLS = [
  "acceptance-qa",
  "anysearch",
  "clarifying",
  "ddd-lifecycle",
  "executing-plans",
  "exploring",
  "quick-fix",
  "requirement-analysis",
  "test-driven-development",
  "using-git-worktrees",
  "visual-preview",
  "writing-plans",
  "wtf",
];

const cleanBaseEnv = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_") && !k.startsWith("SPEC_DEV_")),
);

function getEnvCI(envObj, name) {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(envObj)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

function withEnvPath(baseEnv, newPath) {
  const out = {};
  for (const [k, v] of Object.entries(baseEnv)) {
    if (/^path$/i.test(k)) continue;
    out[k] = v;
  }
  out.PATH = newPath;
  if (process.platform === "win32") {
    const sysRoot = getEnvCI(baseEnv, "SystemRoot") ?? getEnvCI(process.env, "SystemRoot");
    if (sysRoot && !getEnvCI(out, "SystemRoot")) out.SystemRoot = sysRoot;
    const comspec = getEnvCI(baseEnv, "ComSpec") ?? getEnvCI(process.env, "ComSpec");
    if (comspec && !getEnvCI(out, "ComSpec")) out.ComSpec = comspec;
  }
  return out;
}

function findExecutableOnPath(names, envObj = process.env) {
  const rawPath = getEnvCI(envObj, "PATH") || "";
  for (const entry of rawPath.split(path.delimiter)) {
    const dir = entry.trim().replace(/^"(.*)"$/, "$1");
    if (!dir) continue;
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function makeTempDir(t, prefix) {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function createAgyStubScript(dir, config = {}) {
  const scriptPath = path.join(dir, "agy-stub.mjs");
  const tracePath = path.join(dir, "trace.jsonl");
  const sessionStubPath = path.join(dir, "session-stub.mjs");
  writeFileSync(
    sessionStubPath,
    `import { appendFileSync } from "node:fs";
const traceFile = ${JSON.stringify(tracePath)};
const badOutput = ${JSON.stringify(Boolean(config.badSessionOutput))};
appendFileSync(traceFile, JSON.stringify({
  stage: "SessionStart",
  argv: process.argv.slice(2),
  cwd: process.cwd(),
  HOME: process.env.HOME ?? null,
  USERPROFILE: process.env.USERPROFILE ?? null,
  SPEC_DEV_SESSION_STATE_DIR: process.env.SPEC_DEV_SESSION_STATE_DIR ?? null,
  AGY_CLI_DISABLE_AUTO_UPDATE: process.env.AGY_CLI_DISABLE_AUTO_UPDATE ?? null,
}) + "\\n");
if (badOutput) {
  process.stdout.write("not-valid-json{{{");
  process.exit(0);
}
process.stdout.write(JSON.stringify({
  injectSteps: [{ systemMessage: { systemMessage: "1 spec(s): 1 active, 0 superseded" } }],
}) + "\\n");
`,
  );

  writeFileSync(
    scriptPath,
    `import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const traceFile = ${JSON.stringify(tracePath)};
const sessionStub = ${JSON.stringify(sessionStubPath)};
const cfg = ${JSON.stringify(config)};
const argv = process.argv.slice(2);
const home = process.env.HOME || process.env.USERPROFILE || "";

appendFileSync(traceFile, JSON.stringify({
  stage: argv[0] === "--version" ? "--version" : argv.slice(0, 2).join(" "),
  argv,
  cwd: process.cwd(),
  HOME: process.env.HOME ?? null,
  USERPROFILE: process.env.USERPROFILE ?? null,
  SPEC_DEV_SESSION_STATE_DIR: process.env.SPEC_DEV_SESSION_STATE_DIR ?? null,
  AGY_CLI_DISABLE_AUTO_UPDATE: process.env.AGY_CLI_DISABLE_AUTO_UPDATE ?? null,
  matchedEnvKeys: Object.keys(process.env).filter((k) => /^(?:HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|AGY_CLI_DISABLE_AUTO_UPDATE)$/i.test(k)).sort(),
}) + "\\n");

if (argv[0] === "--version") {
  if (cfg.writeProbeMarker && process.env.SPEC_DEV_SESSION_STATE_DIR) {
    mkdirSync(process.env.SPEC_DEV_SESSION_STATE_DIR, { recursive: true });
    writeFileSync(path.join(process.env.SPEC_DEV_SESSION_STATE_DIR, "probe-marker.txt"), "probed\\n");
  }
  console.log("1.5.30-stub");
  process.exit(0);
}

if (argv[0] === "plugin" && argv[1] === "validate") {
  if (cfg.failValidate) {
    console.error("stub validate failed");
    process.exit(1);
  }
  const targetDir = argv[2];
  const hasRootPluginJson = existsSync(path.join(targetDir, "plugin.json"));
  const isSource = existsSync(path.join(targetDir, ".spec-dev"));
  const findings = [
    { severity: "warning", file: "AGENTS.md", message: "never loaded" },
    { severity: "warning", file: "commands", message: "never loaded" },
    { severity: "warning", file: "hooks/hooks.json", message: "never loaded" },
  ];
  if (hasRootPluginJson) {
    findings.push({ severity: "warning", file: "plugin.json", message: "ignored" });
  }
  if (isSource && cfg.sourceUnexpectedWarning) {
    findings.push({ severity: "warning", file: "unexpected-source.txt", message: cfg.sourceUnexpectedWarning });
  }
  console.log(JSON.stringify({
    dir: targetDir,
    manifest: ".antigravity-plugin/plugin.json",
    name: "spec-dev",
    agentPluginsSpec: false,
    components: { agents: 0, hooks: 1, mcpServers: 0, rules: 0, sidecars: 0, skills: 13 },
    findings,
  }));
  process.exit(0);
}

if (argv[0] === "plugin" && argv[1] === "install") {
  if (cfg.failInstall) {
    console.error("stub install failed");
    process.exit(1);
  }
  const targetDir = argv[2];
  const installDir = path.join(home, ".gemini", "config", "plugins", "spec-dev");
  mkdirSync(path.dirname(installDir), { recursive: true });
  cpSync(targetDir, installDir, { recursive: true });
  writeFileSync(path.join(installDir, "hooks.json"), JSON.stringify({
    "spec-dev-session": {
      enabled: true,
      SessionStart: [{ type: "command", command: \`"\${process.execPath}" "\${sessionStub}"\`, timeout: 10 }],
    },
  }, null, 2) + "\\n");
  console.log("installed ok");
  process.exit(0);
}

if (argv[0] === "plugin" && argv[1] === "list") {
  const defaultInstallPath = path.join(home, ".gemini", "config", "plugins", "spec-dev");
  const actualPath = cfg.overrideListPath === "HOME_SELF"
    ? home
    : cfg.overrideListPath
      ? cfg.overrideListPath
      : defaultInstallPath;
  const entry = {
    name: "spec-dev",
    enabled: true,
    version: cfg.overrideVersion ?? ${JSON.stringify(pkgVersion)},
    source: "antigravity",
    path: actualPath,
    skills: cfg.overrideSkills ?? ${JSON.stringify(EXPECTED_SKILLS)},
    hooks: cfg.overrideHooks ?? ["spec-dev-session"],
  };
  const list = cfg.extraListPlugin
    ? [entry, { name: "unrelated-plugin", enabled: true, version: "0.0.1", path: actualPath, skills: [], hooks: [] }]
    : [entry];
  console.log(JSON.stringify(list));
  process.exit(0);
}

console.error("unexpected stub argv: " + JSON.stringify(argv));
process.exit(1);
`,
  );

  const readTrace = () =>
    existsSync(tracePath)
      ? readFileSync(tracePath, "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : [];

  return { agyCommand: [process.execPath, scriptPath], tracePath, readTrace };
}

test("assertAgyValidationReport 按形态过滤多工具警告、规范化路径并拒绝错误/非法计数", () => {
  const baseReport = (manifest, findings, overrides = {}) => ({
    dir: "/tmp/plugin",
    manifest,
    name: "spec-dev",
    agentPluginsSpec: false,
    components: {
      agents: 0,
      hooks: 1,
      mcpServers: 0,
      rules: 0,
      sidecars: 0,
      skills: 13,
      ...overrides.components,
    },
    findings,
  });

  // POSIX 路径：source 与 portable 允许 commands、hooks/hooks.json、plugin.json、AGENTS.md
  for (const format of ["source", "portable"]) {
    const res = assertAgyValidationReport(
      baseReport(".antigravity-plugin/plugin.json", [
        { severity: "warning", file: "AGENTS.md", message: "never loaded" },
        { severity: "warning", file: "commands", message: "never loaded" },
        { severity: "warning", file: "hooks/hooks.json", message: "never loaded" },
        { severity: "warning", file: "plugin.json", message: "ignored" },
      ]),
      { expectedSkills: 13, expectedHooks: 1, format },
    );
    assert.equal(res.skills, 13);
    assert.equal(res.hooks, 1);
    assert.equal(res.ignoredWarnings.length, 4);
  }

  // Windows 反斜杠路径规范化匹配
  const winRes = assertAgyValidationReport(
    baseReport(".antigravity-plugin\\plugin.json", [
      { severity: "warning", file: "AGENTS.md", message: "never loaded" },
      { severity: "warning", file: "commands", message: "never loaded" },
      { severity: "warning", file: "hooks\\hooks.json", message: "never loaded" },
      { severity: "warning", file: "plugin.json", message: "ignored" },
    ]),
    { expectedSkills: 13, expectedHooks: 1, format: "portable" },
  );
  assert.equal(winRes.skills, 13);
  assert.equal(winRes.hooks, 1);
  assert.equal(winRes.ignoredWarnings.length, 4);

  // git 允许 AGENTS.md、commands、hooks/hooks.json，拒绝根 plugin.json warning
  const gitOk = assertAgyValidationReport(
    baseReport(".antigravity-plugin/plugin.json", [
      { severity: "warning", file: "AGENTS.md", message: "never loaded" },
      { severity: "warning", file: "commands", message: "never loaded" },
      { severity: "warning", file: "hooks/hooks.json", message: "never loaded" },
    ]),
    { expectedSkills: 13, expectedHooks: 1, format: "git" },
  );
  assert.equal(gitOk.ignoredWarnings.length, 3);

  assert.throws(
    () =>
      assertAgyValidationReport(
        baseReport(".antigravity-plugin/plugin.json", [{ severity: "warning", file: "plugin.json", message: "ignored" }]),
        { expectedSkills: 13, expectedHooks: 1, format: "git" },
      ),
    /plugin\.json|warning/i,
  );

  // 拒绝 error、未在白名单 warning、no logo note、错误 manifest、skills !== 13、hooks === 0 / 2
  const badCases = [
    ["error finding", baseReport(".antigravity-plugin/plugin.json", [{ severity: "error", file: "hooks.json", message: "bad hook" }])],
    ["unexpected warning", baseReport(".antigravity-plugin/plugin.json", [{ severity: "warning", file: "skills/foo.md", message: "unknown" }])],
    ["no logo note", baseReport(".antigravity-plugin/plugin.json", [{ severity: "note", file: ".antigravity-plugin/plugin.json", message: "no logo set" }])],
    ["wrong manifest", baseReport("plugin.json", [])],
    ["skills mismatch", baseReport(".antigravity-plugin/plugin.json", [], { components: { skills: 12 } })],
    ["hooks === 0", baseReport(".antigravity-plugin/plugin.json", [], { components: { hooks: 0 } })],
    ["hooks === 2", baseReport(".antigravity-plugin/plugin.json", [], { components: { hooks: 2 } })],
  ];
  for (const [label, report] of badCases) {
    assert.throws(
      () => assertAgyValidationReport(report, { expectedSkills: 13, expectedHooks: 1, format: "source" }),
      Error,
      `expected assertAgyValidationReport to reject: ${label}`,
    );
  }
});

test("isStrictSubdir 跨平台严格子目录判定（POSIX 与 Windows）", () => {
  assert.equal(isStrictSubdir("/tmp/包 & 甲", "/tmp/包 & 甲/spec-dev-pack-1", path.posix), true);
  assert.equal(isStrictSubdir("/tmp/包 & 甲", "/tmp/包 & 甲", path.posix), false);
  assert.equal(isStrictSubdir("/tmp/包 & 甲", "/tmp/包 & 乙/spec-dev-pack-1", path.posix), false);
  assert.equal(isStrictSubdir("/tmp/home", "/tmp/home-evil/spec-dev", path.posix), false);

  assert.equal(isStrictSubdir("C:\\tmp\\包 & 甲", "C:\\tmp\\包 & 甲\\spec-dev-pack-1", path.win32), true);
  assert.equal(isStrictSubdir("C:\\tmp\\包 & 甲", "C:\\tmp\\包 & 甲", path.win32), false);
  assert.equal(isStrictSubdir("C:\\tmp\\包 & 甲", "C:\\tmp\\包 & 乙\\spec-dev-pack-1", path.win32), false);
  assert.equal(isStrictSubdir("C:\\tmp\\home", "C:\\tmp\\home-evil\\spec-dev", path.win32), false);
  assert.equal(isStrictSubdir("C:\\tmp\\包 & 甲", "D:\\tmp\\包 & 甲\\spec-dev-pack-1", path.win32), false);
});

test("buildDistribution 支持含空格/&/中文的 tempDir 与 output，并透传 spawnImpl/env", (t) => {
  const outer = makeTempDir(t, "agy-build-special-");
  const specialTempDir = path.join(outer, "tmp 包 & 甲");
  mkdirSync(specialTempDir, { recursive: true });
  const testEnv = { ...cleanBaseEnv, GIT_DIR: "/should/be/stripped" };

  for (const format of ["portable", "git"]) {
    const outputDir = path.join(outer, `out ${format} 包 & 甲`);
    const calls = [];
    const spySpawn = (cmd, args, options) => {
      const res = spawnSync(cmd, args, options);
      calls.push({
        cmd,
        args: [...(args || [])],
        cwd: options?.cwd,
        env: options?.env ? { ...options.env } : undefined,
        input: options?.input,
        windowsVerbatimArguments: options?.windowsVerbatimArguments,
        status: res.status,
      });
      return res;
    };

    let buildErr = null;
    try {
      buildDistribution(outputDir, { format, env: testEnv, tempDir: specialTempDir, spawnImpl: spySpawn });
    } catch (err) {
      buildErr = err;
    }
    assert.equal(buildErr, null, `${format} buildDistribution failed: ${buildErr?.message}`);
    assert.equal(calls.length, 2, `${format}: expected 2 spawnImpl calls (npm + tar), got ${calls.length}`);

    // 产物完整且 git 无根 plugin.json
    assert.ok(existsSync(path.join(outputDir, ".antigravity-plugin/plugin.json")));
    assert.ok(existsSync(path.join(outputDir, "assets/logo.svg")));
    assert.ok(existsSync(path.join(outputDir, "hooks.json")));
    assert.equal(existsSync(path.join(outputDir, "plugin.json")), format === "portable");

    const [npmCall, tarCall] = calls;
    assert.equal(npmCall.env?.GIT_DIR, undefined, "GIT_* must be stripped from npm env");
    assert.equal(tarCall.env?.GIT_DIR, undefined, "GIT_* must be stripped from tar env");

    let logicalNpmArgs;
    if (npmCall.env && Object.hasOwn(npmCall.env, "__SPEC_DEV_NPM_ARG_0")) {
      assert.equal(npmCall.windowsVerbatimArguments, true);
      logicalNpmArgs = [];
      for (let i = 0; Object.hasOwn(npmCall.env, `__SPEC_DEV_NPM_ARG_${i}`); i++) {
        logicalNpmArgs.push(npmCall.env[`__SPEC_DEV_NPM_ARG_${i}`]);
      }
    } else {
      logicalNpmArgs = npmCall.args;
    }
    const destIdx = logicalNpmArgs.indexOf("--pack-destination");
    assert.notEqual(destIdx, -1, `missing --pack-destination in npm args: ${JSON.stringify(logicalNpmArgs)}`);
    const packDest = logicalNpmArgs[destIdx + 1];
    assert.equal(isStrictSubdir(specialTempDir, packDest), true, `--pack-destination ${packDest} must be strictly inside ${specialTempDir}`);
    assert.ok(packDest.includes("tmp 包 & 甲"), `packDest lost special chars: ${packDest}`);

    // tar 调用：cwd 为完整保留特殊字符的 outputDir，纯 ASCII 参数经 stdin 解压（规避 Windows bsdtar ANSI argv 损坏中文 -C 路径与盘符冒号问题）
    assert.equal(path.resolve(tarCall.cwd), path.resolve(outputDir), "tar cwd must equal outputDir");
    assert.ok(tarCall.cwd.includes(`out ${format} 包 & 甲`), `tar cwd lost special chars: ${tarCall.cwd}`);
    assert.deepEqual(tarCall.args, ["-xzf", "-", "--strip-components=1"]);
    assert.equal(Buffer.isBuffer(tarCall.input), true, "tar input must be a tarball Buffer");
    assert.ok(tarCall.input.length > 0, "tar input Buffer must be non-empty");

    if (process.platform === "win32") {
      const expectedTarExe = resolveWindowsTar(testEnv);
      assert.equal(path.isAbsolute(tarCall.cmd), true, `Windows tar cmd must be absolute, got ${tarCall.cmd}`);
      assert.equal(path.resolve(tarCall.cmd), path.resolve(expectedTarExe));
    }
  }
});

test("buildDistribution Windows cmd-fallback 参数传递验证", (t) => {
  if (process.platform !== "win32") {
    t.skip("Windows-only cmd-fallback buildDistribution path");
    return;
  }
  const outer = makeTempDir(t, "agy-win-cmdfb-");
  const fakeBin = path.join(outer, "bin 包 & 甲");
  const specialTempDir = path.join(outer, "tmp 包 & 甲");
  const outputDir = path.join(outer, "out 包 & 甲");
  mkdirSync(fakeBin, { recursive: true });
  mkdirSync(specialTempDir, { recursive: true });
  writeFileSync(path.join(fakeBin, "npm.cmd"), "@echo off\r\n");

  const fakeEnv = withEnvPath(cleanBaseEnv, fakeBin);
  const recorded = [];
  const fakeSpawn = (cmd, args, options) => {
    recorded.push({ cmd, args: [...(args || [])], options });
    return {
      status: 0,
      stdout: JSON.stringify([{ filename: "pkg.tgz", files: [{ path: "package.json" }] }]),
      stderr: "",
    };
  };

  assert.throws(
    () => buildDistribution(outputDir, { format: "portable", env: fakeEnv, tempDir: specialTempDir, spawnImpl: fakeSpawn }),
    (err) => err?.code === "ENOENT" && err?.path === "tar",
  );
  assert.ok(recorded.length >= 1, "expected npmCall to be recorded before tar ENOENT");
  const npmCall = recorded[0];
  assert.equal(npmCall.options?.windowsVerbatimArguments, true);
  assert.equal(npmCall.options?.env?.__SPEC_DEV_NPM_CMD, path.join(fakeBin, "npm.cmd"));
  const packDest = Object.entries(npmCall.options?.env || {})
    .filter(([k]) => k.startsWith("__SPEC_DEV_NPM_ARG_"))
    .map(([, v]) => v)
    .find((v) => v.includes("tmp 包 & 甲"));
  assert.ok(packDest && isStrictSubdir(specialTempDir, packDest), `expected special tempDir in envOverrides, got ${packDest}`);
});

test("resolveWindowsNpm 同源 node-cli 分支", (t) => {
  const outer = makeTempDir(t, "agy-win-npm-cli-");
  const binDir = path.join(outer, "node 包 & 甲");
  const npmCli = path.join(binDir, "node_modules", "npm", "bin", "npm-cli.js");
  mkdirSync(path.dirname(npmCli), { recursive: true });
  writeFileSync(path.join(binDir, "npm.cmd"), "@echo off\r\n");
  writeFileSync(npmCli, "console.log(JSON.stringify(process.argv.slice(2)));\n");

  const sampleArgs = ["pack", "--pack-destination", "dir 包 & 甲 %NAME%"];
  const resolved = resolveWindowsNpm(withEnvPath(cleanBaseEnv, binDir), sampleArgs);
  assert.ok(resolved && typeof resolved === "object", "resolveWindowsNpm must return an object");
  assert.equal(resolved.command, process.execPath);
  assert.deepEqual(resolved.args, [npmCli, ...sampleArgs]);
  assert.equal(resolved.mode, "node-cli");
  assert.equal(resolved.windowsVerbatimArguments, false);
  assert.deepEqual(resolved.envOverrides, {});

  const runRes = spawnSync(resolved.command, resolved.args, {
    encoding: "utf8",
    env: { ...cleanBaseEnv, NAME: "SHOULD_NOT_EXPAND" },
  });
  assert.equal(runRes.status, 0, runRes.stderr);
  assert.deepEqual(JSON.parse(runRes.stdout), sampleArgs);
});

test("resolveWindowsNpm cmd-fallback 分支、ComSpec 大小写统一与 npm_execpath 隔离反例", (t) => {
  const outer = makeTempDir(t, "agy-win-npm-fb-");
  const binDir = path.join(outer, "npm 包 & 甲");
  mkdirSync(binDir, { recursive: true });
  const npmCmd = path.join(binDir, "npm.cmd");
  const argvPrinter = path.join(outer, "print-argv.mjs");
  writeFileSync(argvPrinter, "console.log(JSON.stringify(process.argv.slice(2)));\n");
  writeFileSync(npmCmd, `@echo off\r\n"${process.execPath}" "${argvPrinter}" %*\r\n`);

  const sampleArgs = ["pack", "--pack-destination", "dir 包 & 甲 %NAME%"];
  const cases = [
    { label: "ComSpec", env: { PATH: binDir, ComSpec: "C:\\Custom\\cmd.exe", npm_execpath: "/other/npm-cli.js" }, expectedCmd: "C:\\Custom\\cmd.exe" },
    { label: "COMSPEC", env: { Path: binDir, COMSPEC: "C:\\Upper\\cmd.exe", npm_execpath: "/other/npm-cli.js" }, expectedCmd: "C:\\Upper\\cmd.exe" },
    { label: "missing ComSpec", env: { PATH: binDir, npm_execpath: "/other/npm-cli.js" }, expectedCmd: "cmd.exe" },
  ];
  for (const { label, env: testEnv, expectedCmd } of cases) {
    const resolved = resolveWindowsNpm(testEnv, sampleArgs);
    assert.ok(resolved && typeof resolved === "object", `${label}: must return object`);
    assert.equal(resolved.command, expectedCmd, `${label}: wrong ComSpec command`);
    assert.equal(resolved.mode, "cmd-fallback");
    assert.equal(resolved.windowsVerbatimArguments, true);
    assert.deepEqual(resolved.args.slice(0, 3), ["/d", "/s", "/c"]);
    assert.equal(resolved.envOverrides.__SPEC_DEV_NPM_CMD, npmCmd);
    sampleArgs.forEach((arg, idx) => {
      assert.equal(resolved.envOverrides[`__SPEC_DEV_NPM_ARG_${idx}`], arg);
    });
  }

  if (process.platform === "win32") {
    const realResolved = resolveWindowsNpm(withEnvPath(cleanBaseEnv, binDir), sampleArgs);
    const res = spawnSync(realResolved.command, realResolved.args, {
      encoding: "utf8",
      windowsVerbatimArguments: realResolved.windowsVerbatimArguments,
      env: { ...cleanBaseEnv, ...realResolved.envOverrides, NAME: "SHOULD_NOT_EXPAND" },
    });
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.deepEqual(JSON.parse(res.stdout), sampleArgs);
  }
});

test("resolveWindowsNpm 缺失 npm.cmd 分支（拒绝 npm.exe 与 npm_execpath 回退）", (t) => {
  const outer = makeTempDir(t, "agy-win-npm-miss-");
  const binDir = path.join(outer, "bin");
  mkdirSync(binDir, { recursive: true });
  writeFileSync(path.join(binDir, "npm.exe"), "not-cmd");
  assert.throws(
    () => resolveWindowsNpm({ PATH: binDir, npm_execpath: "/inherited/npm-cli.js" }, ["pack"]),
    (err) => err instanceof Error && err.code === "ENOENT" && err.path === "npm",
  );
});

test("resolveWindowsTar 大小写无关 PATH 解析与缺失报错", (t) => {
  const outer = makeTempDir(t, "agy-win-tar-");
  const binDir = path.join(outer, "tar-bin");
  const emptyDir = path.join(outer, "empty-bin");
  mkdirSync(binDir, { recursive: true });
  mkdirSync(emptyDir, { recursive: true });
  const expected = path.join(binDir, "tar.exe");
  writeFileSync(expected, "stub");

  for (const testEnv of [{ PATH: binDir }, { Path: binDir }]) {
    const tarPath = resolveWindowsTar(testEnv);
    assert.equal(typeof tarPath, "string", "resolveWindowsTar must return string path");
    assert.equal(tarPath, expected);
  }

  assert.throws(
    () => resolveWindowsTar({ PATH: emptyDir }),
    (err) => err instanceof Error && err.code === "ENOENT" && err.path === "tar",
  );
});

test("resolveWindowsNpm 与 resolveWindowsTar 支持软链化的 npm.cmd / tar.exe", (t) => {
  const outer = makeTempDir(t, "agy-win-symlink-");
  const realBin = path.join(outer, "real-bin");
  const shimBin = path.join(outer, "shim-bin");
  const realNpmCli = path.join(realBin, "node_modules", "npm", "bin", "npm-cli.js");
  mkdirSync(path.dirname(realNpmCli), { recursive: true });
  mkdirSync(shimBin, { recursive: true });
  writeFileSync(path.join(realBin, "npm.cmd"), "@echo off\r\n");
  writeFileSync(realNpmCli, "console.log('ok');\n");
  writeFileSync(path.join(realBin, "tar.exe"), "stub-tar");

  try {
    symlinkSync(path.join(realBin, "npm.cmd"), path.join(shimBin, "npm.cmd"));
    symlinkSync(path.join(realBin, "tar.exe"), path.join(shimBin, "tar.exe"));
  } catch (err) {
    if (process.platform === "win32" && err?.code === "EPERM") {
      t.skip("Windows environment lacks symlink privilege (EPERM)");
      return;
    }
    throw err;
  }

  const resolvedNpm = resolveWindowsNpm({ PATH: shimBin }, ["pack"]);
  assert.ok(resolvedNpm && typeof resolvedNpm === "object");
  assert.equal(resolvedNpm.mode, "node-cli");
  assert.equal(realpathSync(resolvedNpm.args[0]), realpathSync(realNpmCli));

  const resolvedTar = resolveWindowsTar({ PATH: shimBin });
  assert.equal(resolvedTar, path.resolve(path.join(shimBin, "tar.exe")));
});

test("runOfficialAgyValidateCheck 大小写无关剥离混写用户目录环境变量", (t) => {
  const outer = makeTempDir(t, "agy-env-ci-");
  const stub = createAgyStubScript(outer);
  const logs = [];
  const mixedEnv = {
    ...cleanBaseEnv,
    UserProfile: "/real/mixed-userprofile",
    Home: "/real/mixed-home",
    HomeDrive: "Z:",
    HomePath: "\\real\\path",
    Agy_Cli_Disable_Auto_Update: "false",
  };
  const fakeBuild = (output, opts) => {
    mkdirSync(path.join(output, ".antigravity-plugin"), { recursive: true });
    writeFileSync(path.join(output, ".antigravity-plugin/plugin.json"), JSON.stringify({ name: "spec-dev", version: pkgVersion }));
    writeFileSync(path.join(output, "hooks.json"), JSON.stringify({ "spec-dev-session": { enabled: true, SessionStart: [] } }));
    if (opts?.format === "portable") {
      writeFileSync(path.join(output, "plugin.json"), JSON.stringify({ name: "spec-dev", version: pkgVersion }));
    }
    return output;
  };
  runOfficialAgyValidateCheck({
    repoRoot: root,
    requireAgy: true,
    agyCommand: stub.agyCommand,
    buildDistributionFn: fakeBuild,
    env: mixedEnv,
    log: (m) => logs.push(m),
  });
  const trace = stub.readTrace().filter((r) => r.stage !== "SessionStart");
  assert.ok(trace.length > 0);
  for (const rec of trace) {
    assert.ok(!rec.matchedEnvKeys.includes("UserProfile"), `mixed-case UserProfile leaked in ${rec.stage}: ${JSON.stringify(rec.matchedEnvKeys)}`);
    assert.ok(!rec.matchedEnvKeys.includes("Home"), `mixed-case Home leaked in ${rec.stage}: ${JSON.stringify(rec.matchedEnvKeys)}`);
    assert.ok(!rec.matchedEnvKeys.includes("HomeDrive"), `mixed-case HomeDrive leaked in ${rec.stage}: ${JSON.stringify(rec.matchedEnvKeys)}`);
    assert.ok(!rec.matchedEnvKeys.includes("HomePath"), `mixed-case HomePath leaked in ${rec.stage}: ${JSON.stringify(rec.matchedEnvKeys)}`);
    assert.ok(!rec.matchedEnvKeys.includes("Agy_Cli_Disable_Auto_Update"), `mixed-case AGY auto-update key leaked in ${rec.stage}`);
    assert.notEqual(rec.USERPROFILE, "/real/mixed-userprofile");
    assert.equal(rec.USERPROFILE, rec.HOME);
  }
});

test("installAndVerifyAgyPlugin 负例单测", (t) => {
  const outer = makeTempDir(t, "agy-install-neg-");
  const dummyPlugin = path.join(outer, "plugin-src");
  mkdirSync(dummyPlugin, { recursive: true });
  writeFileSync(path.join(dummyPlugin, "hooks.json"), "{}\n");

  const runNeg = (stubConfig, extraOpts = {}) => {
    const caseDir = path.join(outer, `case-${Math.random().toString(36).slice(2, 8)}`);
    mkdirSync(caseDir, { recursive: true });
    const { agyCommand } = createAgyStubScript(caseDir, stubConfig);
    return installAndVerifyAgyPlugin(dummyPlugin, {
      expectedVersion: pkgVersion,
      expectedSkills: EXPECTED_SKILLS,
      expectedHookGroups: ["spec-dev-session"],
      agyCommand,
      env: cleanBaseEnv,
      ...extraOpts,
    });
  };

  assert.throws(() => runNeg({ failInstall: true }), /install/i);
  assert.throws(() => runNeg({ overrideSkills: EXPECTED_SKILLS.slice(0, 12) }), /skill/i);
  assert.throws(() => runNeg({ overrideHooks: [] }), /hook/i);
  assert.throws(() => runNeg({ extraListPlugin: true }), /length|exactly 1|unique|plugin/i);

  // 返回 path 等于真实存在的 isolatedHome 自身
  const homeSelf = path.join(outer, "home-self");
  mkdirSync(homeSelf, { recursive: true });
  assert.throws(
    () => runNeg({ overrideListPath: "HOME_SELF" }, { isolatedHome: homeSelf, isolatedStateDir: path.join(homeSelf, ".state") }),
    /outside isolated HOME/i,
  );

  // 返回 path 位于真实创建的同名前缀兄弟目录 ${isolatedHome}-evil/spec-dev（不得误判为 ENOENT）
  const homePrefix = path.join(outer, "home-prefix");
  const evilSibling = path.join(`${homePrefix}-evil`, "spec-dev");
  mkdirSync(homePrefix, { recursive: true });
  mkdirSync(evilSibling, { recursive: true });
  assert.throws(
    () => runNeg({ overrideListPath: evilSibling }, { isolatedHome: homePrefix, isolatedStateDir: path.join(homePrefix, ".state") }),
    (err) => err instanceof Error && /outside isolated HOME/i.test(err.message) && !/ENOENT/.test(err.message),
  );

  // 经 realpathImpl + pathImpl 注入模拟 Windows 跨盘符拒绝
  const homeDrive = path.join(outer, "home-drive");
  const realInstall = path.join(homeDrive, ".gemini/config/plugins/spec-dev");
  mkdirSync(homeDrive, { recursive: true });
  assert.throws(
    () =>
      runNeg(
        {},
        {
          isolatedHome: homeDrive,
          isolatedStateDir: path.join(homeDrive, ".state"),
          pathImpl: path.win32,
          realpathImpl: (p) => (path.resolve(p) === path.resolve(homeDrive) ? "C:\\tmp\\home" : "D:\\tmp\\home\\spec-dev"),
        },
      ),
    /outside isolated HOME/i,
  );
  assert.ok(existsSync(realInstall));

  // hooks.json SessionStart 输出畸形 JSON
  assert.throws(() => runNeg({ badSessionOutput: true }), /SessionStart|JSON/i);
});

test("runOfficialAgyValidateCheck 三形态对称校验、全 5 阶段隔离与失败/清理异常无摘要", (t) => {
  // 1. 正例对照：全 5 阶段隔离 + 4 独立域唯一性 + probe 清理 + 仅输出一次摘要
  const posDir = makeTempDir(t, "agy-orch-pos-");
  const posStub = createAgyStubScript(posDir, { writeProbeMarker: true });
  const logs = [];
  let probeCheckedDuringBuild = false;
  let capturedProbeHome = null;

  const fakeBuild = (output, opts) => {
    if (!probeCheckedDuringBuild) {
      const versionRec = posStub.readTrace().find((r) => r.stage === "--version");
      assert.ok(versionRec, "expected --version trace before first buildDistributionFn");
      capturedProbeHome = versionRec.HOME;
      assert.equal(existsSync(capturedProbeHome), false, "probeHome must be cleaned before build starts");
      assert.equal(existsSync(path.join(versionRec.SPEC_DEV_SESSION_STATE_DIR, "probe-marker.txt")), false, "probe-marker.txt must be cleaned");
      probeCheckedDuringBuild = true;
    }
    mkdirSync(path.join(output, ".antigravity-plugin"), { recursive: true });
    writeFileSync(path.join(output, ".antigravity-plugin/plugin.json"), JSON.stringify({ name: "spec-dev", version: pkgVersion }));
    writeFileSync(path.join(output, "hooks.json"), JSON.stringify({ "spec-dev-session": { enabled: true, SessionStart: [] } }));
    if (opts?.format === "portable") {
      writeFileSync(path.join(output, "plugin.json"), JSON.stringify({ name: "spec-dev", version: pkgVersion }));
    }
    return output;
  };

  const res = runOfficialAgyValidateCheck({
    repoRoot: root,
    requireAgy: true,
    agyCommand: posStub.agyCommand,
    buildDistributionFn: fakeBuild,
    env: cleanBaseEnv,
    log: (msg) => logs.push(msg),
  });
  assert.equal(res.skipped, false);
  assert.equal(probeCheckedDuringBuild, true);
  assert.equal(logs.length, 1, `expected exactly 1 summary log, got ${logs.length}`);
  assert.match(logs[0], /source/i);
  assert.match(logs[0], /portable/i);
  assert.match(logs[0], /git/i);

  const trace = posStub.readTrace();
  const realHomes = new Set([os.homedir(), process.env.HOME, process.env.USERPROFILE].filter(Boolean));
  const versionRecs = trace.filter((r) => r.stage === "--version");
  const validateRecs = trace.filter((r) => r.stage === "plugin validate");
  const installRecs = trace.filter((r) => r.stage === "plugin install");
  const listRecs = trace.filter((r) => r.stage === "plugin list");
  const sessionRecs = trace.filter((r) => r.stage === "SessionStart");
  assert.equal(versionRecs.length, 1);
  assert.equal(validateRecs.length, 3);
  assert.equal(installRecs.length, 3);
  assert.equal(listRecs.length, 3);
  assert.equal(sessionRecs.length, 3);

  for (const rec of trace) {
    assert.ok(rec.HOME && typeof rec.HOME === "string", `missing HOME in ${rec.stage}`);
    assert.equal(rec.USERPROFILE, rec.HOME, `USERPROFILE must equal HOME in ${rec.stage}`);
    assert.equal(rec.AGY_CLI_DISABLE_AUTO_UPDATE, "true", `AGY_CLI_DISABLE_AUTO_UPDATE must be true in ${rec.stage}`);
    assert.ok(typeof rec.SPEC_DEV_SESSION_STATE_DIR === "string" && rec.SPEC_DEV_SESSION_STATE_DIR.length > 0);
    assert.equal(realHomes.has(rec.HOME), false, `HOME must not match real user home in ${rec.stage}`);
    assert.equal(realHomes.has(rec.USERPROFILE), false, `USERPROFILE must not match real user home in ${rec.stage}`);
  }
  assert.equal(isStrictSubdir(versionRecs[0].HOME, versionRecs[0].SPEC_DEV_SESSION_STATE_DIR), true);

  // 同一形态内 4 阶段复用相同 HOME / USERPROFILE / SPEC_DEV_SESSION_STATE_DIR
  for (let i = 0; i < 3; i++) {
    const h = validateRecs[i].HOME;
    const s = validateRecs[i].SPEC_DEV_SESSION_STATE_DIR;
    for (const r of [installRecs[i], listRecs[i], sessionRecs[i]]) {
      assert.equal(r.HOME, h);
      assert.equal(r.USERPROFILE, h);
      assert.equal(r.SPEC_DEV_SESSION_STATE_DIR, s);
    }
  }
  // 跨 { probe, source, portable, git } 四个隔离域各指标均 4 个唯一值
  const domains = [versionRecs[0], validateRecs[0], validateRecs[1], validateRecs[2]];
  assert.equal(new Set(domains.map((d) => d.HOME)).size, 4);
  assert.equal(new Set(domains.map((d) => d.USERPROFILE)).size, 4);
  assert.equal(new Set(domains.map((d) => d.SPEC_DEV_SESSION_STATE_DIR)).size, 4);

  // 2. source 未知 warning 负例：拒绝于报告校验阶段，零 install，零摘要
  const warnDir = makeTempDir(t, "agy-orch-warn-");
  const warnStub = createAgyStubScript(warnDir, { sourceUnexpectedWarning: "UNEXPECTED_SOURCE_SENTINEL_R04" });
  const warnLogs = [];
  assert.throws(
    () =>
      runOfficialAgyValidateCheck({
        repoRoot: root,
        requireAgy: true,
        agyCommand: warnStub.agyCommand,
        buildDistributionFn: fakeBuild,
        env: cleanBaseEnv,
        log: (msg) => warnLogs.push(msg),
      }),
    (err) =>
      err instanceof Error &&
      /source/i.test(err.message) &&
      /validate report/i.test(err.message) &&
      err.message.includes("UNEXPECTED_SOURCE_SENTINEL_R04"),
  );
  assert.equal(warnStub.readTrace().filter((r) => r.stage === "plugin install").length, 0);
  assert.equal(warnLogs.length, 0);

  // 3. 清理异常无摘要负例：三形态全部跑完后 cleanupFn 抛 EBUSY，零摘要
  const cleanDir = makeTempDir(t, "agy-orch-clean-");
  const cleanStub = createAgyStubScript(cleanDir);
  const cleanLogs = [];
  let capturedWorkDir = null;
  t.after(() => {
    if (capturedWorkDir) rmSync(capturedWorkDir, { recursive: true, force: true });
  });
  assert.throws(
    () =>
      runOfficialAgyValidateCheck({
        repoRoot: root,
        requireAgy: true,
        agyCommand: cleanStub.agyCommand,
        buildDistributionFn: fakeBuild,
        env: cleanBaseEnv,
        log: (msg) => cleanLogs.push(msg),
        cleanupFn: (workDir) => {
          capturedWorkDir = workDir;
          const e = new Error("EBUSY: resource busy");
          e.code = "EBUSY";
          throw e;
        },
      }),
    /EBUSY/,
  );
  const cleanTrace = cleanStub.readTrace();
  assert.equal(cleanTrace.filter((r) => r.stage === "plugin validate").length, 3);
  assert.equal(cleanTrace.filter((r) => r.stage === "plugin install").length, 3);
  assert.equal(cleanTrace.filter((r) => r.stage === "plugin list").length, 3);
  assert.equal(cleanTrace.filter((r) => r.stage === "SessionStart").length, 3);
  assert.equal(cleanLogs.length, 0, "cleanup failure must never emit success summary");
});

test("Scenario: --agy-validate 校验三种形态、完成隔离安装与组件发现并在缺 CLI 时按模式处理 - 缺 agy 软跳过与硬失败", (t) => {
  const outer = makeTempDir(t, "agy-missing-");
  const emptyBin = path.join(outer, "empty-bin");
  const emptyCwd = path.join(outer, "empty-cwd");
  mkdirSync(emptyBin, { recursive: true });
  mkdirSync(emptyCwd, { recursive: true });

  const isolatedEnv = withEnvPath(cleanBaseEnv, emptyBin);

  // ① 子进程 --agy-validate 软跳过
  const soft = spawnSync(process.execPath, [checkPluginScript, "--agy-validate"], {
    cwd: emptyCwd,
    env: isolatedEnv,
    encoding: "utf8",
  });
  assert.equal(soft.status, 0, soft.stderr || soft.stdout);
  assert.match(soft.stderr, /skipping --agy-validate|未找到.*agy/i);
  assert.doesNotMatch(soft.stdout, /Official Antigravity CLI/i);

  // ② 直接调 runOfficialAgyValidateCheck 传入不存在入口
  let buildCalls = 0;
  const directLogs = [];
  const softDirect = runOfficialAgyValidateCheck({
    repoRoot: root,
    requireAgy: false,
    agyCommand: [path.join(emptyBin, "nonexistent-agy")],
    buildDistributionFn: () => {
      buildCalls++;
      return "";
    },
    env: isolatedEnv,
    log: (m) => directLogs.push(m),
  });
  assert.equal(softDirect?.skipped, true);
  assert.equal(buildCalls, 0);
  assert.equal(directLogs.length, 0);

  assert.throws(
    () =>
      runOfficialAgyValidateCheck({
        repoRoot: root,
        requireAgy: true,
        agyCommand: [path.join(emptyBin, "nonexistent-agy")],
        buildDistributionFn: () => {
          buildCalls++;
          return "";
        },
        env: isolatedEnv,
        log: (m) => directLogs.push(m),
      }),
    /agy.*not found|未找到.*agy|--require-agy/i,
  );
  assert.equal(buildCalls, 0);
  assert.equal(directLogs.length, 0);

  // ③ 子进程 --agy-validate --require-agy 硬失败退出 1
  const hard = spawnSync(process.execPath, [checkPluginScript, "--agy-validate", "--require-agy"], {
    cwd: emptyCwd,
    env: isolatedEnv,
    encoding: "utf8",
  });
  assert.equal(hard.status, 1, `expected exit 1, got ${hard.status}\nstdout:${hard.stdout}\nstderr:${hard.stderr}`);
  assert.match(hard.stderr, /agy.*not found|未找到.*agy|--require-agy/i);
  assert.doesNotMatch(hard.stdout, /Official Antigravity CLI/i);
});

test("Scenario: --agy-validate 缺 npm 独立夹具验证 env 贯通且未进入 tar", (t) => {
  const outer = makeTempDir(t, "agy-no-npm-");
  const tarOnlyBin = path.join(outer, "tar-only-bin");
  mkdirSync(tarOnlyBin, { recursive: true });
  if (process.platform === "win32") {
    const hostTar = findExecutableOnPath(["tar.exe"]);
    assert.ok(hostTar, "Windows host must have tar.exe");
    writeFileSync(path.join(tarOnlyBin, "tar.exe"), readFileSync(hostTar));
  } else {
    const hostTar = findExecutableOnPath(["tar"]);
    assert.ok(hostTar, "POSIX host must have tar");
    symlinkSync(hostTar, path.join(tarOnlyBin, "tar"));
  }

  const okStub = createAgyStubScript(outer);
  const logs = [];
  let tarCalls = 0;
  const spyBuild = (out, opts) =>
    buildDistribution(out, {
      ...opts,
      spawnImpl: (cmd, args, options) => {
        if (/tar(\.exe)?$/i.test(path.basename(cmd))) tarCalls++;
        return spawnSync(cmd, args, options);
      },
    });

  assert.throws(
    () =>
      runOfficialAgyValidateCheck({
        repoRoot: root,
        requireAgy: true,
        agyCommand: okStub.agyCommand,
        buildDistributionFn: spyBuild,
        env: withEnvPath(cleanBaseEnv, tarOnlyBin),
        log: (m) => logs.push(m),
      }),
    (err) => err instanceof Error && err.code === "ENOENT" && (err.path === "npm" || /\bnpm\b/i.test(err.message)),
  );
  assert.ok(okStub.readTrace().some((r) => r.stage === "--version"));
  assert.equal(tarCalls, 0);
  assert.equal(logs.length, 0);
});

test("Scenario: --agy-validate 缺 tar 独立夹具证明 npm 先成功再于 tar 阶段失败", (t) => {
  const outer = makeTempDir(t, "agy-no-tar-");
  const npmOnlyBin = path.join(outer, "npm-only-bin");
  mkdirSync(npmOnlyBin, { recursive: true });

  if (process.platform === "win32") {
    const hostNpmCmd = findExecutableOnPath(["npm.cmd"]);
    assert.ok(hostNpmCmd, "Windows host must have npm.cmd");
    const hostNpmCli = path.join(path.dirname(hostNpmCmd), "node_modules", "npm", "bin", "npm-cli.js");
    assert.ok(existsSync(hostNpmCli), `expected host npm-cli.js at ${hostNpmCli}`);
    writeFileSync(path.join(npmOnlyBin, "npm.cmd"), "@echo off\r\n");
    const fwdCli = path.join(npmOnlyBin, "node_modules", "npm", "bin", "npm-cli.js");
    mkdirSync(path.dirname(fwdCli), { recursive: true });
    writeFileSync(path.join(npmOnlyBin, "node_modules", "npm", "package.json"), '{"type":"module"}\n');
    writeFileSync(fwdCli, `import { pathToFileURL } from "node:url";\nawait import(pathToFileURL(${JSON.stringify(hostNpmCli)}).href);\n`);
  } else {
    const hostNpm = findExecutableOnPath(["npm"]);
    assert.ok(hostNpm, "POSIX host must have npm");
    symlinkSync(process.execPath, path.join(npmOnlyBin, "node"));
    symlinkSync(hostNpm, path.join(npmOnlyBin, "npm"));
  }

  const okStub = createAgyStubScript(outer);
  const logs = [];
  const spawnRecords = [];
  const spyBuild = (out, opts) =>
    buildDistribution(out, {
      ...opts,
      spawnImpl: (cmd, args, options) => {
        const res = spawnSync(cmd, args, options);
        spawnRecords.push({ cmd, args: [...(args || [])], status: res.status });
        return res;
      },
    });

  assert.throws(
    () =>
      runOfficialAgyValidateCheck({
        repoRoot: root,
        requireAgy: true,
        agyCommand: okStub.agyCommand,
        buildDistributionFn: spyBuild,
        env: withEnvPath(cleanBaseEnv, npmOnlyBin),
        log: (m) => logs.push(m),
      }),
    (err) => err instanceof Error && err.code === "ENOENT" && (err.path === "tar" || /\btar\b/i.test(err.message)),
  );
  assert.ok(okStub.readTrace().some((r) => r.stage === "--version"));
  const npmPackRec = spawnRecords.find((r) => r.args.includes("pack"));
  assert.ok(npmPackRec, `expected npm pack call in spy records: ${JSON.stringify(spawnRecords)}`);
  assert.equal(npmPackRec.status, 0, "npm pack must succeed before tar fails");
  assert.equal(logs.length, 0);
});

test("Scenario: --agy-validate 在 agy 存在但校验失败时报错且不打印摘要", (t) => {
  const outer = makeTempDir(t, "agy-fail-val-");
  const failStub = createAgyStubScript(outer, { failValidate: true });
  const logs = [];

  assert.throws(
    () =>
      runOfficialAgyValidateCheck({
        repoRoot: root,
        requireAgy: true,
        agyCommand: failStub.agyCommand,
        buildDistributionFn: (out) => {
          mkdirSync(out, { recursive: true });
          return out;
        },
        env: cleanBaseEnv,
        log: (m) => logs.push(m),
      }),
    /agy plugin validate/i,
  );
  const trace = failStub.readTrace();
  assert.ok(trace.some((r) => r.stage === "--version"));
  assert.ok(trace.some((r) => r.stage === "plugin validate"));
  assert.equal(logs.length, 0);
});

test("Scenario: check-plugin --codex-validate --agy-validate 双标志顺序执行（全平台缺 CLI 组合）", (t) => {
  const outer = makeTempDir(t, "agy-combo-all-");
  const buildOnlyBin = path.join(outer, "build-only-bin");
  const emptyCwd = path.join(outer, "empty-cwd");
  mkdirSync(buildOnlyBin, { recursive: true });
  mkdirSync(emptyCwd, { recursive: true });

  let buildOnlyPath = buildOnlyBin;
  if (process.platform === "win32") {
    const hostNpmCmd = findExecutableOnPath(["npm.cmd"]);
    assert.ok(hostNpmCmd, "Windows host must have npm.cmd");
    const hostNpmCli = path.join(path.dirname(hostNpmCmd), "node_modules", "npm", "bin", "npm-cli.js");
    writeFileSync(path.join(buildOnlyBin, "npm.cmd"), "@echo off\r\n");
    const fwdCli = path.join(buildOnlyBin, "node_modules", "npm", "bin", "npm-cli.js");
    mkdirSync(path.dirname(fwdCli), { recursive: true });
    writeFileSync(path.join(buildOnlyBin, "node_modules", "npm", "package.json"), '{"type":"module"}\n');
    writeFileSync(fwdCli, `import { pathToFileURL } from "node:url";\nawait import(pathToFileURL(${JSON.stringify(hostNpmCli)}).href);\n`);
    const sys32 = path.join(getEnvCI(process.env, "SystemRoot") || "C:\\Windows", "System32");
    for (const forbidden of ["codex.exe", "codex.com", "agy.exe", "agy.com"]) {
      assert.equal(existsSync(path.join(sys32, forbidden)), false, `unexpected ${forbidden} in System32`);
      assert.equal(existsSync(path.join(root, forbidden)), false, `unexpected ${forbidden} in repoRoot`);
    }
    buildOnlyPath = `${buildOnlyBin}${path.delimiter}${sys32}`;
  } else {
    const hostNpm = findExecutableOnPath(["npm"]);
    const hostTar = findExecutableOnPath(["tar"]);
    const hostGzip = findExecutableOnPath(["gzip"]);
    assert.ok(hostNpm && hostTar, "POSIX host must have npm and tar");
    symlinkSync(process.execPath, path.join(buildOnlyBin, "node"));
    symlinkSync(hostNpm, path.join(buildOnlyBin, "npm"));
    symlinkSync(hostTar, path.join(buildOnlyBin, "tar"));
    if (hostGzip) symlinkSync(hostGzip, path.join(buildOnlyBin, "gzip"));
  }

  const res = spawnSync(
    process.execPath,
    [checkPluginScript, "--codex-validate", "--agy-validate", "--require-agy"],
    { cwd: emptyCwd, env: withEnvPath(cleanBaseEnv, buildOnlyPath), encoding: "utf8" },
  );
  assert.equal(res.status, 1, `expected exit 1, got ${res.status}\nstdout:${res.stdout}\nstderr:${res.stderr}`);
  assert.match(res.stderr, /Codex CLI not found|跳过 --codex-validate/i);
  assert.match(res.stderr, /agy.*not found|未找到.*agy|--require-agy/i);
  assert.doesNotMatch(res.stdout, /Official Antigravity CLI/i);
});

test("Scenario: check-plugin --codex-validate --agy-validate 双标志顺序执行（POSIX fake codex + fake agy）", (t) => {
  if (process.platform === "win32") {
    t.skip("POSIX shim test");
    return;
  }
  const outer = makeTempDir(t, "agy-combo-posix-");
  const shimBin = path.join(outer, "shim-bin");
  const emptyCwd = path.join(outer, "empty-cwd");
  const agyTrace = path.join(outer, "agy-trace.jsonl");
  mkdirSync(shimBin, { recursive: true });
  mkdirSync(emptyCwd, { recursive: true });

  const hostNpm = findExecutableOnPath(["npm"]);
  const hostTar = findExecutableOnPath(["tar"]);
  const hostGzip = findExecutableOnPath(["gzip"]);
  assert.ok(hostNpm && hostTar);
  symlinkSync(process.execPath, path.join(shimBin, "node"));
  symlinkSync(hostNpm, path.join(shimBin, "npm"));
  symlinkSync(hostTar, path.join(shimBin, "tar"));
  if (hostGzip) symlinkSync(hostGzip, path.join(shimBin, "gzip"));

  const pluginId = `spec-dev@${codexMarketplaceName}`;
  const fakeCodexPath = path.join(shimBin, "codex");
  writeFileSync(
    fakeCodexPath,
    `#!${process.execPath}
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
if (args[0] === "plugin" && args[1] === "marketplace" && args[2] === "add") {
  process.exit(0);
}
if (args[0] === "plugin" && args[1] === "add") {
  const cacheDir = path.join(process.env.CODEX_HOME, "plugins", "cache", ${JSON.stringify(codexMarketplaceName)}, "spec-dev", ${JSON.stringify(pkgVersion)}, "skills", "exploring");
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(path.join(cacheDir, "SKILL.md"), "# exploring\\n");
  process.exit(0);
}
if (args[0] === "app-server") {
  const rl = createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (!msg.id) return;
    if (msg.method === "initialize") {
      console.log(JSON.stringify({ id: msg.id, result: {} }));
    } else if (msg.method === "hooks/list") {
      console.log(JSON.stringify({
        id: msg.id,
        result: {
          data: [{
            errors: [],
            warnings: [],
            hooks: [{ key: "session-1", pluginId: ${JSON.stringify(pluginId)}, eventName: "sessionStart", enabled: true, trustStatus: "untrusted" }],
          }],
        },
      }));
    } else if (msg.method === "plugin/read") {
      console.log(JSON.stringify({
        id: msg.id,
        result: {
          plugin: {
            summary: { id: ${JSON.stringify(pluginId)} },
            hooks: [{ key: "session-1" }],
          },
        },
      }));
    }
  });
}
`,
  );
  chmodSync(fakeCodexPath, 0o755);

  const fakeAgyPath = path.join(shimBin, "agy");
  writeFileSync(
    fakeAgyPath,
    `#!${process.execPath}
import { appendFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(agyTrace)}, JSON.stringify(args) + "\\n");
if (args[0] === "--version") {
  console.log("1.5.30-fake");
  process.exit(0);
}
console.error("fake agy validate failure");
process.exit(1);
`,
  );
  chmodSync(fakeAgyPath, 0o755);

  const readAgyTrace = () =>
    existsSync(agyTrace)
      ? readFileSync(agyTrace, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse)
      : [];

  // ① Codex 真实成功 + agy 失败
  const res1 = spawnSync(process.execPath, [checkPluginScript, "--codex-validate", "--agy-validate"], {
    cwd: emptyCwd,
    env: withEnvPath(cleanBaseEnv, shimBin),
    encoding: "utf8",
  });
  assert.equal(res1.status, 1, `stdout:${res1.stdout}\nstderr:${res1.stderr}`);
  assert.match(res1.stdout, /Official Codex CLI install and hook discovery passed/);
  assert.doesNotMatch(res1.stdout, /Official Antigravity CLI/i);
  const t1 = readAgyTrace();
  assert.ok(t1.some((a) => a[0] === "--version"));
  assert.ok(t1.some((a) => a[0] === "plugin" && a[1] === "validate"));

  // ② 移除 codex（软跳过）+ agy 仍运行并失败
  rmSync(fakeCodexPath);
  writeFileSync(agyTrace, "");
  const res2 = spawnSync(process.execPath, [checkPluginScript, "--codex-validate", "--agy-validate"], {
    cwd: emptyCwd,
    env: withEnvPath(cleanBaseEnv, shimBin),
    encoding: "utf8",
  });
  assert.equal(res2.status, 1);
  assert.match(res2.stderr, /Codex CLI not found|跳过 --codex-validate/i);
  const t2 = readAgyTrace();
  assert.ok(t2.some((a) => a[0] === "--version"));
  assert.ok(t2.some((a) => a[0] === "plugin" && a[1] === "validate"));
});

test("Scenario: check-plugin --help 与 --agy-validate/--require-agy 参数边界", (t) => {
  const help = spawnSync(process.execPath, [checkPluginScript, "--help"], { encoding: "utf8", env: cleanBaseEnv });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /six plugin manifests/i);
  assert.match(help.stdout, /--agy-validate/);
  assert.match(help.stdout, /--require-agy/);

  const tmpDir = makeTempDir(t, "agy-bad-root-");
  const badRootCombo = spawnSync(process.execPath, [checkPluginScript, "--root", tmpDir, "--agy-validate"], {
    encoding: "utf8",
    env: cleanBaseEnv,
  });
  assert.equal(badRootCombo.status, 2);
  assert.match(badRootCombo.stderr, /--agy-validate cannot be combined with a non-default --root/);

  const lonelyRequire = spawnSync(process.execPath, [checkPluginScript, "--require-agy"], {
    encoding: "utf8",
    env: cleanBaseEnv,
  });
  assert.equal(lonelyRequire.status, 2);
  assert.match(lonelyRequire.stderr, /--require-agy.*--agy-validate/i);
});

test("Scenario: 本机存在 agy 时端到端真实运行 --agy-validate --require-agy", (t) => {
  const hostAgy = findExecutableOnPath(process.platform === "win32" ? ["agy.exe", "agy.cmd", "agy"] : ["agy"]);
  if (!hostAgy) {
    t.skip("agy CLI not installed on this machine");
    return;
  }
  const res = spawnSync(process.execPath, [checkPluginScript, "--agy-validate", "--require-agy"], {
    cwd: root,
    env: cleanBaseEnv,
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `real --agy-validate failed:\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`);
  assert.match(res.stdout, /source/i);
  assert.match(res.stdout, /portable/i);
  assert.match(res.stdout, /git/i);
  assert.match(res.stdout, /13 skills/);
  assert.match(res.stdout, /spec-dev-session/);
  assert.match(res.stdout, /SessionStart/);
});
