import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isWithinWorkspace } from "../../guardrail/lib/spec-data.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sessionScript = path.join(root, "guardrail/session-context.mjs");
const driftScript = path.join(root, "guardrail/check-spec-drift.mjs");
const checkPluginScript = path.join(root, "scripts/check-plugin.mjs");
const baseEnv = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_") && !k.startsWith("SPEC_DEV_")),
);

const VALID_SVG_128 = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#2563EB"/></svg>\n';
const VALID_HOOKS_JSON = {
  "spec-dev-session": {
    enabled: true,
    SessionStart: [
      {
        type: "command",
        command: "node ./guardrail/session-context.mjs --host antigravity",
        timeout: 10,
      },
    ],
  },
};

function parseHookJson(stdout, label = "hook stdout") {
  assert.ok(typeof stdout === "string" && stdout.trim().length > 0, `${label} must be non-empty JSON, got: ${JSON.stringify(stdout)}`);
  return JSON.parse(stdout);
}

function runGit(dir, args) {
  const res = spawnSync("git", args, { cwd: dir, env: baseEnv, encoding: "utf8" });
  assert.equal(res.status, 0, `git ${args.join(" ")} failed:\n${res.stderr || res.stdout}`);
  return res.stdout.trim();
}

function createSpecRepo(parentDir, name, specs) {
  const dir = path.join(parentDir, name);
  mkdirSync(dir, { recursive: true });
  runGit(dir, ["init", "-q", "-b", "main"]);
  runGit(dir, ["config", "user.name", "Test"]);
  runGit(dir, ["config", "user.email", "test@example.invalid"]);
  runGit(dir, ["config", "commit.gpgSign", "false"]);
  for (const [rel, body] of Object.entries(specs)) {
    const file = path.join(dir, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, body);
  }
  runGit(dir, ["add", "."]);
  runGit(dir, ["-c", "core.hooksPath=/dev/null", "commit", "-qm", "init"]);
  return realpathSync(dir);
}

function createPluginFixture(t, overrides = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "agy-hooks-check-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const put = (rel, body) => {
    const p = path.join(dir, rel);
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, body);
  };
  put("plugin.json", JSON.stringify({
    $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
    name: "spec-dev",
    version: "1.0.0",
  }, null, 2) + "\n");
  put(".claude-plugin/plugin.json", JSON.stringify({ name: "spec-dev", version: "1.0.0" }));
  put(".claude-plugin/marketplace.json", JSON.stringify({
    metadata: { version: "1.0.0" },
    plugins: [{ name: "spec-dev", skills: ["./skills/demo"] }],
  }));
  put(".codex-plugin/plugin.json", JSON.stringify({ name: "spec-dev", version: "1.0.0" }));
  put(".antigravity-plugin/plugin.json", JSON.stringify({
    $schema: "https://antigravity.google/schemas/v1/plugin.json",
    name: "spec-dev",
    displayName: "Spec Dev",
    version: "1.0.0",
    description: "Spec-driven development plugin",
    logo: "assets/logo.svg",
    suggestedPrompts: ["Prompt 1", "Prompt 2", "Prompt 3"],
    author: { name: "FlameMida", url: "https://github.com/FlameMida" },
    license: "MIT",
    keywords: ["spec-dev"],
  }, null, 2) + "\n");
  put("assets/logo.svg", VALID_SVG_128);
  put("package.json", JSON.stringify({ name: "spec-dev", version: "1.0.0" }));
  put("skills/demo/SKILL.md", "---\nname: demo\ndescription: demo\n---\n# Demo\n");
  if (overrides.hooksJson !== null) {
    put("hooks.json", JSON.stringify(overrides.hooksJson ?? VALID_HOOKS_JSON, null, 2) + "\n");
  }
  if (overrides.includeSessionScript !== false) {
    put("guardrail/session-context.mjs", "// stub\n");
  }
  return dir;
}

test("插件根 hooks.json 声明与 check-plugin 严格结构校验", (t) => {
  const rootHooksPath = path.join(root, "hooks.json");
  assert.ok(existsSync(rootHooksPath), "插件根 hooks.json 必须存在");
  const parsed = JSON.parse(readFileSync(rootHooksPath, "utf8"));
  assert.ok(parsed["spec-dev-session"] && typeof parsed["spec-dev-session"] === "object", "必须声明 spec-dev-session 组");
  assert.notEqual(parsed["spec-dev-session"].enabled, false, "spec-dev-session 不得默认禁用");
  assert.ok(Array.isArray(parsed["spec-dev-session"].SessionStart), "SessionStart 必须为扁平数组");
  assert.equal(parsed["spec-dev-session"].SessionStart.length, 1, "SessionStart 必须恰好包含 1 条 handler");
  const handler = parsed["spec-dev-session"].SessionStart[0];
  assert.equal(handler.hooks, undefined, "SessionStart 必须为扁平 handler 而非嵌套组");
  assert.equal(handler.type ?? "command", "command");
  assert.match(handler.command, /node\s+\.\/guardrail\/session-context\.mjs\s+--host\s+antigravity/);

  // 合法基线通过
  const baseDir = createPluginFixture(t);
  const baseRes = spawnSync(process.execPath, [checkPluginScript, "--root", baseDir], { encoding: "utf8", env: baseEnv });
  assert.equal(baseRes.status, 0, baseRes.stderr || baseRes.stdout);

  // 逐项变异均退出码 1 并报对应诊断
  const mutations = [
    { label: "缺失 hooks.json", opts: { hooksJson: null }, pattern: /hooks\.json.*missing|missing.*hooks\.json/i },
    { label: "缺少 spec-dev-session 组", opts: { hooksJson: { "other-group": VALID_HOOKS_JSON["spec-dev-session"] } }, pattern: /spec-dev-session/i },
    { label: "spec-dev-session enabled:false", opts: { hooksJson: { "spec-dev-session": { ...VALID_HOOKS_JSON["spec-dev-session"], enabled: false } } }, pattern: /enabled/i },
    {
      label: "嵌套 { hooks: [...] } 组",
      opts: { hooksJson: { "spec-dev-session": { enabled: true, SessionStart: [{ hooks: VALID_HOOKS_JSON["spec-dev-session"].SessionStart }] } } },
      pattern: /flat|nested|hooks/i,
    },
    {
      label: "空命令",
      opts: { hooksJson: { "spec-dev-session": { enabled: true, SessionStart: [{ type: "command", command: "   " }] } } },
      pattern: /command/i,
    },
    {
      label: "缺少 --host antigravity",
      opts: { hooksJson: { "spec-dev-session": { enabled: true, SessionStart: [{ type: "command", command: "node ./guardrail/session-context.mjs" }] } } },
      pattern: /--host\s+antigravity/i,
    },
    {
      label: "指向错误脚本",
      opts: { hooksJson: { "spec-dev-session": { enabled: true, SessionStart: [{ type: "command", command: "node ./guardrail/wrong.mjs --host antigravity" }] } } },
      pattern: /session-context\.mjs/i,
    },
    {
      label: "额外多余 handler",
      opts: {
        hooksJson: {
          "spec-dev-session": {
            enabled: true,
            SessionStart: [
              { type: "command", command: "node ./guardrail/session-context.mjs --host antigravity" },
              { type: "command", command: "node ./guardrail/session-context.mjs --host antigravity" },
            ],
          },
        },
      },
      pattern: /1|single|exactly|handler/i,
    },
  ];
  for (const { label, opts, pattern } of mutations) {
    const dir = createPluginFixture(t, opts);
    const res = spawnSync(process.execPath, [checkPluginScript, "--root", dir], { encoding: "utf8", env: baseEnv });
    assert.equal(res.status, 1, `${label}: expected exit 1, got ${res.status}`);
    assert.match(res.stderr, pattern, `${label}: stderr did not match ${pattern}:\n${res.stderr}`);
  }

  // 删去目标脚本报错，恢复后复绿
  const scriptMissingDir = createPluginFixture(t, { includeSessionScript: false });
  const missRes = spawnSync(process.execPath, [checkPluginScript, "--root", scriptMissingDir], { encoding: "utf8", env: baseEnv });
  assert.equal(missRes.status, 1, "missing target script must fail check-plugin");
  assert.match(missRes.stderr, /guardrail\/session-context\.mjs/i);
  mkdirSync(path.join(scriptMissingDir, "guardrail"), { recursive: true });
  writeFileSync(path.join(scriptMissingDir, "guardrail/session-context.mjs"), "// restored\n");
  const restoredRes = spawnSync(process.execPath, [checkPluginScript, "--root", scriptMissingDir], { encoding: "utf8", env: baseEnv });
  assert.equal(restoredRes.status, 0, restoredRes.stderr || restoredRes.stdout);
});

test("Scenario: session-context 的 Antigravity 注入、多工作区定位、空工作区跳过与同会话去重", (t) => {
  const outer = realpathSync(mkdtempSync(path.join(os.tmpdir(), "agy-session-")));
  t.after(() => rmSync(outer, { recursive: true, force: true }));
  const stateDir = path.join(outer, "state");
  const outsideCwd = path.join(outer, "outside");
  mkdirSync(outsideCwd, { recursive: true });

  const repoB = createSpecRepo(outer, "repoB", {
    ".spec-dev/b/spec/b-design.md": "---\nspec_dev:\n  status: active\n  covers: [src/**]\n---\n# B\n",
  });
  const repoA = createSpecRepo(outer, "repoA", {
    ".spec-dev/a1/spec/a1-design.md": "---\nspec_dev:\n  status: active\n  covers: [src/**]\n---\n# A1\n",
    ".spec-dev/a2/spec/a2-design.md": "# A2 plain\n",
  });
  const emptyRepoA = createSpecRepo(outer, "emptyRepoA", { "README.md": "# Empty\n" });
  const zeroActiveRepo = createSpecRepo(outer, "zeroActive", {
    ".spec-dev/plain/spec/plain-design.md": "# Frozen one-page spec\n",
  });
  const nonGitDir = path.join(outer, "not-git");
  mkdirSync(nonGitDir, { recursive: true });

  const invokeSession = (payload, extraArgs = [], cwd = outsideCwd, customStateDir = stateDir) =>
    spawnSync(process.execPath, [sessionScript, "--host", "antigravity", ...extraArgs], {
      cwd,
      encoding: "utf8",
      env: { ...baseEnv, SPEC_DEV_SESSION_STATE_DIR: customStateDir },
      input: JSON.stringify(payload),
    });

  // 1. 官方 SessionStart 嵌套 systemMessage 输出 + 同会话去重 + --explain 只读不写盘
  const explainState = path.join(outer, "explain-state");
  const convId = `agy-conv-${process.pid}-${Date.now()}`;
  const explainRes = invokeSession(
    { hookEventName: "SessionStart", conversationId: convId, cwd: repoB, workspacePaths: [repoB] },
    ["--explain"],
    outsideCwd,
    explainState,
  );
  assert.equal(explainRes.status, 0, explainRes.stderr);
  assert.match(explainRes.stdout, /^decision: inject/);
  assert.equal(existsSync(explainState), false, "--explain must not create stateDir");

  const first = invokeSession({ hookEventName: "SessionStart", conversationId: convId, cwd: repoB, workspacePaths: [repoB] });
  assert.equal(first.status, 0, first.stderr);
  const parsed = parseHookJson(first.stdout, "SessionStart first output");
  assert.ok(Array.isArray(parsed.injectSteps) && parsed.injectSteps.length === 1, `expected injectSteps[1], got: ${first.stdout}`);
  assert.equal(typeof parsed.injectSteps[0]?.systemMessage?.systemMessage, "string", `expected nested systemMessage, got: ${first.stdout}`);
  assert.equal("ephemeralMessage" in parsed.injectSteps[0], false, "must not emit deprecated ephemeralMessage");
  assert.match(parsed.injectSteps[0].systemMessage.systemMessage, /1 spec\(s\): 1 active/);

  const second = invokeSession({ hookEventName: "SessionStart", conversationId: convId, cwd: repoB, workspacePaths: [repoB] });
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(parseHookJson(second.stdout, "SessionStart dedupe output"), {});

  // 2. 空工作区反例：即便进程 cwd 在插件源码仓（含 tracked spec），绝不回退 process.cwd()
  const emptyWsRes = invokeSession({ hookEventName: "SessionStart", conversationId: `${convId}-empty`, cwd: "", workspacePaths: [] }, [], root);
  assert.equal(emptyWsRes.status, 0, emptyWsRes.stderr);
  assert.deepEqual(parseHookJson(emptyWsRes.stdout, "empty workspace output"), {});

  // 3. 多工作区优先级：cwd 优先于 workspacePaths[0]
  const multiRes = invokeSession({
    hookEventName: "SessionStart",
    conversationId: `${convId}-multi`,
    cwd: repoB,
    workspacePaths: [repoA, repoB],
  });
  assert.equal(multiRes.status, 0, multiRes.stderr);
  const multiParsed = parseHookJson(multiRes.stdout, "multi-workspace cwd priority output");
  assert.ok(Array.isArray(multiParsed.injectSteps) && multiParsed.injectSteps.length === 1);
  assert.match(multiParsed.injectSteps[0].systemMessage.systemMessage, /1 spec\(s\): 1 active/);

  // 4. cwd 为空时按 workspacePaths 顺序跳过无 spec 仓库，回退命中 repoB
  const fallbackRes = invokeSession({
    hookEventName: "SessionStart",
    conversationId: `${convId}-fallback`,
    cwd: "",
    workspacePaths: [emptyRepoA, repoB],
  });
  assert.equal(fallbackRes.status, 0, fallbackRes.stderr);
  const fallbackParsed = parseHookJson(fallbackRes.stdout, "workspacePaths fallback output");
  assert.ok(Array.isArray(fallbackParsed.injectSteps) && fallbackParsed.injectSteps.length === 1);
  assert.match(fallbackParsed.injectSteps[0].systemMessage.systemMessage, /1 spec\(s\): 1 active/);

  // 5. 非 Git 目录与全部无 tracked spec 仓库
  for (const [label, ws] of [["non-git", [nonGitDir]], ["empty-repo", [emptyRepoA]]]) {
    const res = invokeSession({ hookEventName: "SessionStart", conversationId: `${convId}-${label}`, cwd: ws[0], workspacePaths: ws });
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(parseHookJson(res.stdout, label), {});
  }

  // 6. 0 active 仓库按 ADR-0013 冻结口径输出
  const zeroRes = invokeSession({
    hookEventName: "SessionStart",
    conversationId: `${convId}-zero`,
    cwd: zeroActiveRepo,
    workspacePaths: [zeroActiveRepo],
  });
  assert.equal(zeroRes.status, 0, zeroRes.stderr);
  const zeroParsed = parseHookJson(zeroRes.stdout, "zero active output");
  assert.ok(Array.isArray(zeroParsed.injectSteps) && zeroParsed.injectSteps.length === 1);
  assert.match(zeroParsed.injectSteps[0].systemMessage.systemMessage, /1 spec\(s\): 0 active/);
  assert.match(zeroParsed.injectSteps[0].systemMessage.systemMessage, /冻结|frozen/i);

  // 7. --host 缺值或未知值退出码 2
  for (const badArgs of [["--host"], ["--host", "unknown-host"]]) {
    const bad = spawnSync(process.execPath, [sessionScript, ...badArgs], { cwd: outsideCwd, env: baseEnv, encoding: "utf8" });
    assert.equal(bad.status, 2, `expected exit 2 for ${badArgs.join(" ")}, got ${bad.status}`);
  }
});

test("Scenario: check-spec-drift 的 Antigravity 编辑拦截、多工作区归属与只读/冲突处理", (t) => {
  const outer = realpathSync(mkdtempSync(path.join(os.tmpdir(), "agy-drift-")));
  t.after(() => rmSync(outer, { recursive: true, force: true }));
  const outsideDir = path.join(outer, "outside");
  mkdirSync(outsideDir, { recursive: true });

  const makeGuarded = (name, specRel = ".spec-dev/demo/spec/demo-design.md") =>
    createSpecRepo(outer, name, {
      [specRel]: "---\nspec_dev:\n  status: active\n  covers: [src/**]\n---\n# Demo\n",
      "src/app.mjs": "export const v = 1;\n",
      "README.md": "# Repo\n",
      "packages/sub/index.mjs": "export const sub = 1;\n",
    });

  const repo = makeGuarded("repo", ".spec-dev/main/spec/main-design.md");
  const repoOther = makeGuarded("repo-other", ".spec-dev/other/spec/other-design.md");
  const repoA = makeGuarded("repoA", ".spec-dev/a/spec/a-design.md");
  const repoB = makeGuarded("repoB", ".spec-dev/b/spec/b-design.md");

  // 嵌套工作区 outerRepo 与 outerRepo/packages/inner
  const outerRepo = makeGuarded("nested-outer", ".spec-dev/outer/spec/outer-design.md");
  const innerDirParent = path.join(outerRepo, "packages");
  const innerRepo = createSpecRepo(innerDirParent, "inner", {
    ".spec-dev/inner/spec/inner-design.md": "---\nspec_dev:\n  status: active\n  covers: [src/**]\n---\n# Inner\n",
    "src/app.mjs": "export const inner = 1;\n",
  });

  const invokeDrift = (payload, cwd = outsideDir) => {
    const res = spawnSync(process.execPath, [driftScript, "--hook", "--host", "antigravity"], {
      cwd,
      env: baseEnv,
      encoding: "utf8",
      input: JSON.stringify(payload),
    });
    assert.equal(res.status, 0, `Antigravity PreToolUse must exit 0, got ${res.status}\nstderr: ${res.stderr}`);
    return parseHookJson(res.stdout, `PreToolUse(${payload.toolCall?.name})`);
  };

  // 1. 现行官方写工具 write_file / edit_file + args.Path（spec 未改 -> deny）
  for (const [toolName, args] of [
    ["write_file", { Path: path.join(repo, "src/app.mjs"), Content: "export const v = 2;\n" }],
    ["edit_file", { Path: path.join(repo, "src/app.mjs"), Target: "1", Replacement: "2" }],
  ]) {
    const out = invokeDrift({
      hookEventName: "PreToolUse",
      cwd: repo,
      workspacePaths: [repo],
      toolCall: { id: "tc-1", name: toolName, args },
    });
    assert.equal(out.decision, "deny", `${toolName} must deny unsynced edit`);
    assert.equal(typeof out.reason, "string");
    assert.match(out.reason, /src\/app\.mjs/);
    assert.match(out.reason, /\.spec-dev\/main\/spec\/main-design\.md/);
    assert.match(out.reason, /How to resolve|如何解除/);
    assert.doesNotMatch(out.reason, /\x1b\[[0-9;]*m/, "reason must not contain ANSI escape codes");
  }

  // 2. 多工作区归属：cwd=repoA，workspacePaths=[repoA, repoB]，写 repoB -> deny 并指明 repoB 的 spec
  const multiDeny = invokeDrift({
    hookEventName: "PreToolUse",
    cwd: repoA,
    workspacePaths: [repoA, repoB],
    toolCall: { id: "tc-multi", name: "edit_file", args: { Path: path.join(repoB, "src/app.mjs"), Target: "1", Replacement: "2" } },
  });
  assert.equal(multiDeny.decision, "deny");
  assert.match(multiDeny.reason, /\.spec-dev\/b\/spec\/b-design\.md/);

  // 同步修改 repoB spec 后放行
  const repoBSpec = path.join(repoB, ".spec-dev/b/spec/b-design.md");
  writeFileSync(repoBSpec, readFileSync(repoBSpec, "utf8") + "\nUpdated B.\n");
  const multiAllow = invokeDrift({
    hookEventName: "PreToolUse",
    cwd: repoA,
    workspacePaths: [repoA, repoB],
    toolCall: { id: "tc-multi-ok", name: "edit_file", args: { Path: path.join(repoB, "src/app.mjs"), Target: "1", Replacement: "2" } },
  });
  assert.deepEqual(multiAllow, { decision: "allow" });

  // 3. 仅有 cwd 无 workspacePaths（含仓库根、子目录与带 active spec 的兄弟仓库对照）
  // 3a. cwd: repo，workspacePaths 缺失或为 []
  for (const wsVal of [undefined, []]) {
    const payload = {
      hookEventName: "PreToolUse",
      cwd: repo,
      ...(wsVal !== undefined ? { workspacePaths: wsVal } : {}),
      toolCall: { id: "tc-cwd-root", name: "write_file", args: { Path: path.join(repo, "src/app.mjs"), Content: "x" } },
    };
    const res = invokeDrift(payload);
    assert.equal(res.decision, "deny", `cwd=repo with workspacePaths=${JSON.stringify(wsVal)} must deny`);
    assert.match(res.reason, /\.spec-dev\/main\/spec\/main-design\.md/);
  }

  // 3b. 子目录 cwd: <repo>/packages/sub + workspacePaths: [] -> 同仓库受保护、兄弟仓库 repo-other 放行
  const subRepoDeny = invokeDrift({
    hookEventName: "PreToolUse",
    cwd: path.join(repo, "packages/sub"),
    workspacePaths: [],
    toolCall: { id: "tc-sub-in", name: "edit_file", args: { Path: path.join(repo, "src/app.mjs"), Target: "1", Replacement: "2" } },
  });
  assert.equal(subRepoDeny.decision, "deny");
  assert.match(subRepoDeny.reason, /\.spec-dev\/main\/spec\/main-design\.md/);

  const subSiblingAllow = invokeDrift({
    hookEventName: "PreToolUse",
    cwd: path.join(repo, "packages/sub"),
    workspacePaths: [],
    toolCall: { id: "tc-sub-sib", name: "edit_file", args: { Path: path.join(repoOther, "src/app.mjs"), Target: "1", Replacement: "2" } },
  });
  assert.deepEqual(subSiblingAllow, { decision: "allow" });

  // 3c. 正例对照：将 repo-other 显式加入 workspacePaths -> 同一路径被 repo-other 的 active spec 拦截
  const siblingExplicitDeny = invokeDrift({
    hookEventName: "PreToolUse",
    cwd: path.join(repo, "packages/sub"),
    workspacePaths: [repo, repoOther],
    toolCall: { id: "tc-sib-explicit", name: "edit_file", args: { Path: path.join(repoOther, "src/app.mjs"), Target: "1", Replacement: "2" } },
  });
  assert.equal(siblingExplicitDeny.decision, "deny");
  assert.match(siblingExplicitDeny.reason, /\.spec-dev\/other\/spec\/other-design\.md/);

  // 4. 同名前缀边界：workspacePaths: [repo] 时编辑 repo-other 放行
  const prefixAllow = invokeDrift({
    hookEventName: "PreToolUse",
    cwd: repo,
    workspacePaths: [repo],
    toolCall: { id: "tc-prefix", name: "write_file", args: { Path: path.join(repoOther, "src/app.mjs"), Content: "x" } },
  });
  assert.deepEqual(prefixAllow, { decision: "allow" });

  // 5. 嵌套工作区：workspacePaths: [outerRepo, innerRepo] 命中内层最长匹配目录
  const nestedDeny = invokeDrift({
    hookEventName: "PreToolUse",
    cwd: outerRepo,
    workspacePaths: [outerRepo, innerRepo],
    toolCall: { id: "tc-nested", name: "edit_file", args: { Path: path.join(innerRepo, "src/app.mjs"), Target: "1", Replacement: "2" } },
  });
  assert.equal(nestedDeny.decision, "deny");
  assert.match(nestedDeny.reason, /\.spec-dev\/inner\/spec\/inner-design\.md/);

  // 6. Windows 盘符根 / UNC / 兄弟前缀 / 跨卷归属纯函数单测
  assert.equal(isWithinWorkspace("C:\\", "C:\\src\\app.mjs", path.win32), true);
  assert.equal(isWithinWorkspace("\\\\server\\share\\", "\\\\server\\share\\src\\app.mjs", path.win32), true);
  assert.equal(isWithinWorkspace("C:\\repo", "C:\\repo-other\\src\\app.mjs", path.win32), false);
  assert.equal(isWithinWorkspace("C:\\repo", "D:\\repo\\src\\app.mjs", path.win32), false);

  // 7. 空工作区相对路径：即便进程 cwd 在含 active spec 的仓库内也不回退 process.cwd()
  const emptyWsAllow = invokeDrift(
    {
      hookEventName: "PreToolUse",
      cwd: "",
      workspacePaths: [],
      toolCall: { id: "tc-empty-ws", name: "write_file", args: { Path: "src/app.mjs", Content: "x" } },
    },
    repo,
  );
  assert.deepEqual(emptyWsAllow, { decision: "allow" });

  // 8. 仓库外绝对路径放行
  const outsideAllow = invokeDrift({
    hookEventName: "PreToolUse",
    cwd: repo,
    workspacePaths: [repo],
    toolCall: { id: "tc-outside", name: "write_file", args: { Path: path.join(outsideDir, "foo.mjs"), Content: "x" } },
  });
  assert.deepEqual(outsideAllow, { decision: "allow" });

  // 9. 软链子目录（Unix）
  if (process.platform !== "win32") {
    const linkDir = path.join(outer, "repo-link");
    symlinkSync(repo, linkDir);
    const symDeny = invokeDrift({
      hookEventName: "PreToolUse",
      cwd: linkDir,
      workspacePaths: [linkDir],
      toolCall: { id: "tc-sym", name: "edit_file", args: { Path: path.join(linkDir, "src/app.mjs"), Target: "1", Replacement: "2" } },
    });
    assert.equal(symDeny.decision, "deny");
    assert.match(symDeny.reason, /\.spec-dev\/main\/spec\/main-design\.md/);
  }

  // 10. 同步修改 spec 后放行现行 write_file / edit_file
  const repoSpec = path.join(repo, ".spec-dev/main/spec/main-design.md");
  const origSpec = readFileSync(repoSpec, "utf8");
  writeFileSync(repoSpec, origSpec + "\nSynced update.\n");
  for (const toolName of ["write_file", "edit_file"]) {
    const res = invokeDrift({
      hookEventName: "PreToolUse",
      cwd: repo,
      workspacePaths: [repo],
      toolCall: { id: `tc-sync-${toolName}`, name: toolName, args: { Path: path.join(repo, "src/app.mjs") } },
    });
    assert.deepEqual(res, { decision: "allow" });
  }
  writeFileSync(repoSpec, origSpec);

  // 11. 退役旧协议兼容分支（write_to_file / replace_file_content / multi_replace_file_content + TargetFile）
  for (const legacyTool of ["write_to_file", "replace_file_content", "multi_replace_file_content"]) {
    const denyRes = invokeDrift({
      hookEventName: "PreToolUse",
      cwd: repo,
      workspacePaths: [repo],
      toolCall: { id: `tc-leg-${legacyTool}`, name: legacyTool, args: { TargetFile: "src/app.mjs" } },
    });
    assert.equal(denyRes.decision, "deny", `legacy tool ${legacyTool} must deny unsynced edit`);
    assert.match(denyRes.reason, /src\/app\.mjs/);
  }
  writeFileSync(repoSpec, origSpec + "\nSynced legacy.\n");
  for (const legacyTool of ["write_to_file", "replace_file_content", "multi_replace_file_content"]) {
    const allowRes = invokeDrift({
      hookEventName: "PreToolUse",
      cwd: repo,
      workspacePaths: [repo],
      toolCall: { id: `tc-leg-ok-${legacyTool}`, name: legacyTool, args: { TargetFile: "src/app.mjs" } },
    });
    assert.deepEqual(allowRes, { decision: "allow" });
  }
  writeFileSync(repoSpec, origSpec);

  // 12. 只读工具与 run_command 在正常态均放行
  const nonWriteTools = [
    ["read_file", { Path: path.join(repo, "src/app.mjs") }],
    ["search_web", { query: "spec-dev" }],
    ["view_file", { AbsolutePath: path.join(repo, "src/app.mjs") }],
    ["grep_search", { SearchPath: repo, Query: "value" }],
    ["run_command", { CommandLine: "echo hi" }],
  ];
  for (const [toolName, args] of nonWriteTools) {
    const res = invokeDrift({
      hookEventName: "PreToolUse",
      cwd: repo,
      workspacePaths: [repo],
      toolCall: { id: `tc-ro-${toolName}`, name: toolName, args },
    });
    assert.deepEqual(res, { decision: "allow" }, `${toolName} must allow in normal state`);
  }

  // 13. 合并冲突态（未合并索引）：只读与 run_command 仍放行，写工具命中所属仓库（覆盖与未覆盖路径均 fail-closed）deny
  const conflictRepo = makeGuarded("conflict-repo", ".spec-dev/c/spec/c-design.md");
  runGit(conflictRepo, ["checkout", "-qb", "side"]);
  writeFileSync(path.join(conflictRepo, "src/app.mjs"), "export const v = 'side';\n");
  runGit(conflictRepo, ["add", "src/app.mjs"]);
  runGit(conflictRepo, ["-c", "core.hooksPath=/dev/null", "commit", "-qm", "side change"]);
  runGit(conflictRepo, ["checkout", "-q", "main"]);
  writeFileSync(path.join(conflictRepo, "src/app.mjs"), "export const v = 'main';\n");
  runGit(conflictRepo, ["add", "src/app.mjs"]);
  runGit(conflictRepo, ["-c", "core.hooksPath=/dev/null", "commit", "-qm", "main change"]);
  const mergeRes = spawnSync("git", ["merge", "side"], { cwd: conflictRepo, env: baseEnv, encoding: "utf8" });
  assert.notEqual(mergeRes.status, 0, "expected merge conflict");

  for (const [toolName, args] of [
    ["read_file", { Path: path.join(conflictRepo, "src/app.mjs") }],
    ["search_web", { query: "conflict" }],
    ["view_file", { AbsolutePath: path.join(conflictRepo, "src/app.mjs") }],
    ["grep_search", { SearchPath: conflictRepo, Query: "v" }],
    ["run_command", { CommandLine: "git status" }],
  ]) {
    const res = invokeDrift({
      hookEventName: "PreToolUse",
      cwd: conflictRepo,
      workspacePaths: [conflictRepo],
      toolCall: { id: `tc-conf-ro-${toolName}`, name: toolName, args },
    });
    assert.deepEqual(res, { decision: "allow" }, `${toolName} must allow during merge conflict`);
  }

  for (const [toolName, relPath] of [
    ["write_file", "src/app.mjs"],
    ["edit_file", "README.md"],
  ]) {
    const res = invokeDrift({
      hookEventName: "PreToolUse",
      cwd: conflictRepo,
      workspacePaths: [conflictRepo],
      toolCall: { id: `tc-conf-w-${toolName}`, name: toolName, args: { Path: path.join(conflictRepo, relPath) } },
    });
    assert.equal(res.decision, "deny", `${toolName} on ${relPath} must deny during merge conflict`);
    assert.match(res.reason, /src\/app\.mjs/);
    assert.match(res.reason, /unmerged index entry/i);
    assert.match(res.reason, /merge conflict|合并冲突/i);
  }

  // 14. --host 参数校验（缺值 / 未知值 / 非 --hook 模式均退出码 2）
  for (const badArgs of [
    ["--hook", "--host"],
    ["--hook", "--host", "bogus"],
    ["--staged", "--host", "antigravity"],
  ]) {
    const bad = spawnSync(process.execPath, [driftScript, ...badArgs], { cwd: outsideDir, env: baseEnv, encoding: "utf8" });
    assert.equal(bad.status, 2, `expected exit 2 for ${badArgs.join(" ")}, got ${bad.status}`);
  }
});

test("Scenario: 重装 .agents/hooks.json 幂等且保留用户自定义 hook 组", (t) => {
  const outer = realpathSync(mkdtempSync(path.join(os.tmpdir(), "agy-install-")));
  t.after(() => rmSync(outer, { recursive: true, force: true }));
  const installScript = path.join(root, "guardrail/install.mjs");

  const dir = createSpecRepo(outer, "target-repo", {
    ".spec-dev/demo/spec/demo-design.md": "---\nspec_dev:\n  status: active\n  covers: [src/**]\n---\n# Demo\n",
    "src/app.mjs": "export const value = 1;\n",
    "packages/sub/index.mjs": "export const sub = 1;\n",
  });
  const dirOther = createSpecRepo(outer, "target-repo-other", {
    ".spec-dev/other/spec/other-design.md": "---\nspec_dev:\n  status: active\n  covers: [src/**]\n---\n# Other\n",
    "src/app.mjs": "export const other = 1;\n",
  });

  const hooksFile = path.join(dir, ".agents/hooks.json");
  mkdirSync(path.dirname(hooksFile), { recursive: true });
  const expectedMyLint = {
    enabled: true,
    PreToolUse: [
      {
        matcher: "write_file",
        hooks: [{ type: "command", command: "echo custom-lint", timeout: 5 }],
      },
    ],
  };
  writeFileSync(hooksFile, JSON.stringify({ "my-lint": expectedMyLint }, null, 2) + "\n");

  const runInstall = () => {
    const res = spawnSync(process.execPath, [installScript, "--repo", dir, "--no-git-hook", "--no-ci"], {
      cwd: outer,
      env: baseEnv,
      encoding: "utf8",
    });
    assert.equal(res.status, 0, res.stderr || res.stdout);
  };

  // 1. 首次安装：先断言默认启用与结构合法（在修改 enabled: false 之前）
  runInstall();
  const firstRaw = readFileSync(hooksFile, "utf8");
  const firstConfig = JSON.parse(firstRaw);
  assert.ok(firstConfig["spec-dev-guard"], "install.mjs 必须在 .agents/hooks.json 写入 spec-dev-guard 组");
  assert.notEqual(firstConfig["spec-dev-guard"].enabled, false, "首次安装 spec-dev-guard 默认启用");
  assert.equal(firstConfig["spec-dev-guard"].Stop, undefined, "不得安装阻断型 Stop hook");
  assert.deepStrictEqual(firstConfig["my-lint"], expectedMyLint, "首次安装必须保留用户自定义组 my-lint");

  const preGroups = firstConfig["spec-dev-guard"].PreToolUse;
  assert.ok(Array.isArray(preGroups) && preGroups.length === 1, "PreToolUse 必须为合法分组结构");
  assert.ok(typeof preGroups[0].matcher === "string" && Array.isArray(preGroups[0].hooks) && preGroups[0].hooks.length === 1);
  const matcherRe = new RegExp(preGroups[0].matcher);
  for (const name of ["write_file", "edit_file", "write_to_file", "replace_file_content", "multi_replace_file_content"]) {
    assert.ok(matcherRe.test(name), `PreToolUse matcher must match ${name}`);
  }
  const preToolCmd = preGroups[0].hooks[0].command;
  assert.equal(preToolCmd, "node ../scripts/spec-dev/check-spec-drift.mjs --hook --host antigravity");
  assert.ok(!preToolCmd.includes("$("), "命令不得含 POSIX $() 子替换");

  const sessionHandlers = firstConfig["spec-dev-guard"].SessionStart;
  assert.ok(Array.isArray(sessionHandlers) && sessionHandlers.length === 1, "SessionStart 必须为扁平 handler 数组");
  assert.equal(sessionHandlers[0].hooks, undefined, "SessionStart 必须为扁平数组而非嵌套组");
  const sessionCmd = sessionHandlers[0].command;
  assert.equal(sessionCmd, "node ../scripts/spec-dev/session-context.mjs --host antigravity");

  // 2. 默认启用态重复安装：逐字节幂等
  runInstall();
  const secondRaw = readFileSync(hooksFile, "utf8");
  const secondConfig = JSON.parse(secondRaw);
  assert.notEqual(secondConfig["spec-dev-guard"].enabled, false);
  assert.deepStrictEqual(secondConfig["my-lint"], expectedMyLint);
  assert.equal(secondRaw, firstRaw, "默认启用态重复安装文件内容必须逐字节一致");

  // 3. 禁用态连续重装两次：保留 enabled: false 与 my-lint，且两次逐字节一致
  secondConfig["spec-dev-guard"].enabled = false;
  writeFileSync(hooksFile, JSON.stringify(secondConfig, null, 2) + "\n");

  runInstall();
  const disabledRaw1 = readFileSync(hooksFile, "utf8");
  const disabledConfig1 = JSON.parse(disabledRaw1);
  assert.equal(disabledConfig1["spec-dev-guard"].enabled, false, "重装必须保留用户的 enabled: false");
  assert.deepStrictEqual(disabledConfig1["my-lint"], expectedMyLint);

  runInstall();
  const disabledRaw2 = readFileSync(hooksFile, "utf8");
  const disabledConfig2 = JSON.parse(disabledRaw2);
  assert.equal(disabledConfig2["spec-dev-guard"].enabled, false, "第二次重装仍须保留 enabled: false");
  assert.deepStrictEqual(disabledConfig2["my-lint"], expectedMyLint);
  assert.equal(disabledRaw2, disabledRaw1, "禁用态连续两次重装文件内容必须逐字节一致");

  // 4. 以真实执行目录 <dir>/.agents/ 实跑安装后的 PreToolUse 与 SessionStart 命令
  const agentsDir = path.dirname(hooksFile);
  const runHookCmd = (cmd, payload, extraEnv = {}) =>
    spawnSync(cmd, {
      shell: true,
      cwd: agentsDir,
      env: { ...baseEnv, ...extraEnv },
      encoding: "utf8",
      input: JSON.stringify(payload),
    });

  // 4a. cwd=<dir>, workspacePaths=[<dir>] 写 <dir>/src/app.mjs -> deny
  const p1 = runHookCmd(preToolCmd, {
    hookEventName: "PreToolUse",
    cwd: dir,
    workspacePaths: [dir],
    toolCall: { id: "inst-1", name: "write_file", args: { Path: path.join(dir, "src/app.mjs"), Content: "x" } },
  });
  assert.equal(p1.status, 0, p1.stderr);
  assert.equal(parseHookJson(p1.stdout, "installed PreToolUse root").decision, "deny");

  // 4b. 子目录 cwd=<dir>/packages/sub, workspacePaths=[] 写 <dir>/src/app.mjs -> deny
  const p2 = runHookCmd(preToolCmd, {
    hookEventName: "PreToolUse",
    cwd: path.join(dir, "packages/sub"),
    workspacePaths: [],
    toolCall: { id: "inst-2", name: "edit_file", args: { Path: path.join(dir, "src/app.mjs"), Target: "1", Replacement: "2" } },
  });
  assert.equal(p2.status, 0, p2.stderr);
  assert.equal(parseHookJson(p2.stdout, "installed PreToolUse subdir").decision, "deny");

  // 4c. 同一子目录写兄弟仓库 <dir-other>/src/app.mjs -> allow
  const p3 = runHookCmd(preToolCmd, {
    hookEventName: "PreToolUse",
    cwd: path.join(dir, "packages/sub"),
    workspacePaths: [],
    toolCall: { id: "inst-3", name: "edit_file", args: { Path: path.join(dirOther, "src/app.mjs"), Target: "1", Replacement: "2" } },
  });
  assert.equal(p3.status, 0, p3.stderr);
  assert.deepEqual(parseHookJson(p3.stdout, "installed PreToolUse sibling"), { decision: "allow" });

  // 4d. SessionStart 实跑
  const stateDir = path.join(outer, "install-session-state");
  const s1 = runHookCmd(
    sessionCmd,
    { hookEventName: "SessionStart", conversationId: `inst-conv-${process.pid}-${Date.now()}`, cwd: dir, workspacePaths: [dir] },
    { SPEC_DEV_SESSION_STATE_DIR: stateDir },
  );
  assert.equal(s1.status, 0, s1.stderr);
  const s1Json = parseHookJson(s1.stdout, "installed SessionStart");
  assert.ok(Array.isArray(s1Json.injectSteps) && s1Json.injectSteps.length === 1);
  assert.match(s1Json.injectSteps[0].systemMessage.systemMessage, /1 spec\(s\): 1 active/);
});

test("独立 .agents/hooks.json 健康自检（防假阳性）", (t) => {
  const outer = realpathSync(mkdtempSync(path.join(os.tmpdir(), "agy-health-")));
  t.after(() => rmSync(outer, { recursive: true, force: true }));
  const stateDir = path.join(outer, "health-state");

  const repo = createSpecRepo(outer, "health-repo", {
    ".spec-dev/demo/spec/demo-design.md": "---\nspec_dev:\n  status: active\n  covers: [src/**]\n---\n# Demo\n",
  });
  // 仅写入 .agents/hooks.json 引用 scripts/spec-dev/check-spec-drift.mjs，不安装脚本且不含其他宿主配置
  const agentsHooks = path.join(repo, ".agents/hooks.json");
  mkdirSync(path.dirname(agentsHooks), { recursive: true });
  writeFileSync(
    agentsHooks,
    JSON.stringify({
      "spec-dev-guard": {
        enabled: true,
        PreToolUse: [
          {
            matcher: "write_file|edit_file",
            hooks: [{ type: "command", command: "node ../scripts/spec-dev/check-spec-drift.mjs --hook --host antigravity" }],
          },
        ],
      },
    }),
  );

  const explainBefore = spawnSync(process.execPath, [sessionScript, "--explain"], {
    cwd: repo,
    env: { ...baseEnv, SPEC_DEV_SESSION_STATE_DIR: stateDir },
    encoding: "utf8",
  });
  assert.equal(explainBefore.status, 0, explainBefore.stderr);
  assert.match(explainBefore.stdout, /decision: inject/);
  assert.match(explainBefore.stdout, /1 health issue/);

  const injectBefore = spawnSync(process.execPath, [sessionScript, "--host", "antigravity"], {
    cwd: outer,
    env: { ...baseEnv, SPEC_DEV_SESSION_STATE_DIR: stateDir },
    encoding: "utf8",
    input: JSON.stringify({
      hookEventName: "SessionStart",
      conversationId: `health-${process.pid}-${Date.now()}`,
      cwd: repo,
      workspacePaths: [repo],
    }),
  });
  assert.equal(injectBefore.status, 0, injectBefore.stderr);
  const injectJson = parseHookJson(injectBefore.stdout, "health issue SessionStart");
  assert.match(injectJson.injectSteps[0].systemMessage.systemMessage, /scripts\/spec-dev\/check-spec-drift\.mjs/);

  // 移除 .agents/hooks.json 中的引用后健康告警消失
  rmSync(agentsHooks);
  const explainAfter = spawnSync(process.execPath, [sessionScript, "--explain"], {
    cwd: repo,
    env: { ...baseEnv, SPEC_DEV_SESSION_STATE_DIR: stateDir },
    encoding: "utf8",
  });
  assert.equal(explainAfter.status, 0, explainAfter.stderr);
  assert.match(explainAfter.stdout, /decision: inject/);
  assert.doesNotMatch(explainAfter.stdout, /health issue/);
});
