import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const doctor = path.join(repoRoot, "scripts/doctor.mjs");
const runIn = (cwd, env = {}, extraArgs = []) => {
  try {
    return { out: execFileSync("node", [doctor, "--json", ...extraArgs], { cwd, encoding: "utf8", env: { ...process.env, ...env } }), code: 0 };
  } catch (e) {
    return { out: e.stdout ?? "", code: e.status ?? 1 };
  }
};

test("Scenario: 未安装 guardrail 的项目——明确判定与安装指引", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "doctor-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: dir });
    const { out, code } = runIn(dir);
    const r = JSON.parse(out);
    assert.deepEqual(Object.keys(r).sort(), ['anysearch', 'guardrail', 'hooks', 'markers', 'platform']);
    assert.equal(r.guardrail.installed, false);
    assert.match(r.guardrail.hint, /guardrail\/install\.mjs/);
    assert.equal(code, 1, "存在需修复项时退出码应为 1");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Scenario: anysearch 双副本歧义提示", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "doctor-dup-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: dir });
    mkdirSync(path.join(dir, "fake-home/.claude/skills/anysearch-skill-main"), { recursive: true });
    const { out } = runIn(dir, { DOCTOR_HOME: path.join(dir, "fake-home") });
    const r = JSON.parse(out);
    assert.ok(r.anysearch.duplicates.length >= 1, "应检出独立副本");
    assert.match(r.anysearch.hint, /standalone|独立副本/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Scenario: SessionStart hook 挂载域——声明式 hooks.json 与注入回放", () => {
  const { out } = runIn(repoRoot);
  const r = JSON.parse(out);
  assert.ok(["ok", "declared-empty", "missing"].includes(r.hooks.declarative), "declarative 应为三态之一");
  assert.equal(r.hooks.declarative, "ok", "本插件自带 hooks/hooks.json，SessionStart 声明应判 ok");
  assert.ok(r.hooks.injectionReplay.length > 0, "注入决策回放不应为空");
});

test("Scenario: anysearch 版本滞后检测——三态且默认可判定", () => {
  const { out } = runIn(repoRoot);
  const r = JSON.parse(out);
  assert.ok(
    ["up-to-date", "lagging", "unknown"].includes(r.anysearch.lag),
    "lag 应为三态之一（unknown=离线/检查失败不阻塞诊断）"
  );
  if (r.anysearch.lag === "lagging") {
    assert.match(r.anysearch.hint, /滞后|lagging|update-vendored/);
  }
});

test("标记字面量双源同步：doctor.mjs 与 install.mjs 的 START/END 一致", () => {
  const doctorSrc = readFileSync(path.join(repoRoot, "scripts/doctor.mjs"), "utf8");
  const installSrc = readFileSync(path.join(repoRoot, "guardrail/install.mjs"), "utf8");
  const extract = (src, name) => src.match(new RegExp(`(?:const|let)\\s+${name}\\s*=\\s*"([^"]+)"`))?.[1];
  for (const name of ["MARKER_START", "MARKER_END"]) {
    const inDoctor = extract(doctorSrc, name);
    assert.ok(inDoctor, `doctor.mjs 缺 ${name} 常量`);
    const legacy = name === "MARKER_START" ? "START" : "END";
    const inInstall = extract(installSrc, legacy);
    assert.ok(inInstall, `install.mjs 缺 ${legacy} 常量`);
    assert.equal(inDoctor, inInstall, `${name} 与 install.mjs 的 ${legacy} 漂移——标记字面量需两文件联动改`);
  }
});

test("Scenario: 标记顺序颠倒（END 先于 START）判 broken 而非 ok——与 install.mjs 拒改写判定对齐", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "doctor-rev-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: dir });
    writeFileSync(
      path.join(dir, "CLAUDE.md"),
      "spec-dev:guardrail:end -->\n\n中间内容\n\n<!-- spec-dev:guardrail:start —— 本段由 spec-dev 安装器维护，勿手改；重装会覆盖"
    );
    const { out } = runIn(dir);
    const r = JSON.parse(out);
    assert.equal(r.markers["CLAUDE.md"], "broken", "END 先于 START 应判 broken");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("doctor 检查 codexDeclarative、修正 Grok 文案、扫描 .agents/.pi 副本并区分用户与维护者 lag 提示", () => {
  const doctorSrc = readFileSync(doctor, "utf8");
  assert.doesNotMatch(doctorSrc, /Claude Code \/ Grok Build/, "不应称 Grok Build 会自动注入会话上下文");

  // 真实仓库：codexDeclarative 应为 ok
  const realRes = runIn(repoRoot);
  const realReport = JSON.parse(realRes.out);
  assert.equal(realReport.hooks.declarative, "ok");
  assert.equal(realReport.hooks.codexDeclarative, "ok");

  // 隔离插件根：缺 hooks/codex-hooks.json、且模拟 anysearch lagging + .agents/.pi 独立副本
  const dir = mkdtempSync(path.join(tmpdir(), "doctor-root-"));
  const fakePlugin = path.join(dir, "plugin");
  const fakeProject = path.join(dir, "project");
  const fakeHome = path.join(dir, "home");
  try {
    mkdirSync(path.join(fakePlugin, "hooks"), { recursive: true });
    mkdirSync(path.join(fakePlugin, "guardrail"), { recursive: true });
    mkdirSync(path.join(fakePlugin, "scripts"), { recursive: true });
    mkdirSync(path.join(fakePlugin, "skills/anysearch"), { recursive: true });
    writeFileSync(
      path.join(fakePlugin, "hooks/hooks.json"),
      JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "true" }] }] } }),
    );
    writeFileSync(
      path.join(fakePlugin, "hooks.json"),
      JSON.stringify({
        "spec-dev-session": {
          enabled: true,
          SessionStart: [{ type: "command", command: "node ./guardrail/session-context.mjs --host antigravity", timeout: 10 }],
        },
      }),
    );
    writeFileSync(path.join(fakePlugin, "guardrail/session-context.mjs"), 'console.log("decision: skip reason: test");\n');
    writeFileSync(path.join(fakePlugin, "skills/anysearch/SKILL.md"), "# anysearch\n");
    writeFileSync(
      path.join(fakePlugin, "scripts/update-vendored-skill.mjs"),
      'console.log("发现新版本 v9.9.9"); process.exit(1);\n',
    );
    mkdirSync(fakeProject, { recursive: true });
    mkdirSync(path.join(fakeHome, ".agents/skills/anysearch"), { recursive: true });
    mkdirSync(path.join(fakeHome, ".pi/agent/skills/anysearch-copy"), { recursive: true });

    const { out, code } = runIn(fakeProject, { DOCTOR_HOME: fakeHome }, ["--root", fakePlugin]);
    assert.equal(code, 1, "缺失 codex-hooks.json 时退出码应为 1");
    const r = JSON.parse(out);
    assert.equal(r.hooks.declarative, "ok");
    assert.equal(r.hooks.codexDeclarative, "missing");
    assert.equal(r.hooks.agyDeclarative, "ok");
    assert.doesNotMatch(r.hooks.hint, /Grok Build/);
    assert.equal(r.anysearch.duplicates.length, 2, `应同时检出 .agents 与 .pi 下的副本: ${JSON.stringify(r.anysearch.duplicates)}`);
    assert.equal(r.anysearch.lag, "lagging");
    assert.match(r.anysearch.hint, /滞后|lagging/);
    assert.match(r.anysearch.hint, /update-vendored/);
    assert.match(r.anysearch.hint, /重装|更新插件/);
    assert.match(r.anysearch.hint, /维护者/);

    // 缺少 --root 参数值时应报参数错误退出码 2
    const badRoot = runIn(fakeProject, { DOCTOR_HOME: fakeHome }, ["--root"]);
    assert.equal(badRoot.code, 2, "missing --root value must exit with code 2");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Scenario: doctor 报告 Antigravity 平台、hooks 声明与副本", () => {
  // 真实仓库：agyDeclarative 为 ok
  const realReport = JSON.parse(runIn(repoRoot).out);
  assert.equal(realReport.hooks.agyDeclarative, "ok");

  const dir = mkdtempSync(path.join(tmpdir(), "doctor-agy-"));
  const fakePlugin = path.join(dir, "plugin");
  const fakeProject = path.join(dir, "project");
  const emptyHome = path.join(dir, "home-empty");
  const cliHome = path.join(dir, "home-cli");
  const pluginsHome = path.join(dir, "home-plugins");

  const validRootHooks = {
    "spec-dev-session": {
      enabled: true,
      SessionStart: [{ type: "command", command: "node ./guardrail/session-context.mjs --host antigravity", timeout: 10 }],
    },
  };

  try {
    mkdirSync(path.join(fakePlugin, "hooks"), { recursive: true });
    mkdirSync(path.join(fakePlugin, "guardrail"), { recursive: true });
    mkdirSync(path.join(fakePlugin, "scripts"), { recursive: true });
    mkdirSync(path.join(fakePlugin, "skills/anysearch"), { recursive: true });
    mkdirSync(fakeProject, { recursive: true });
    mkdirSync(emptyHome, { recursive: true });
    mkdirSync(path.join(cliHome, ".gemini/antigravity-cli"), { recursive: true });
    mkdirSync(path.join(pluginsHome, ".gemini/config/plugins"), { recursive: true });
    mkdirSync(path.join(pluginsHome, ".gemini/config/skills/anysearch"), { recursive: true });
    mkdirSync(path.join(pluginsHome, ".gemini/antigravity-cli/skills/anysearch-copy"), { recursive: true });

    writeFileSync(
      path.join(fakePlugin, "hooks/hooks.json"),
      JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "true" }] }] } }),
    );
    writeFileSync(
      path.join(fakePlugin, "hooks/codex-hooks.json"),
      JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "true" }] }] } }),
    );
    writeFileSync(path.join(fakePlugin, "hooks.json"), JSON.stringify(validRootHooks));
    writeFileSync(path.join(fakePlugin, "guardrail/session-context.mjs"), 'console.log("decision: skip reason: test");\n');
    writeFileSync(path.join(fakePlugin, "skills/anysearch/SKILL.md"), "# anysearch\n");
    writeFileSync(path.join(fakePlugin, "scripts/update-vendored-skill.mjs"), "process.exit(0);\n");

    // 1. 平台检测正反两态 + 健康基线退出码 0
    const baseEmpty = runIn(fakeProject, { DOCTOR_HOME: emptyHome }, ["--root", fakePlugin]);
    assert.equal(baseEmpty.code, 0, `healthy baseline must exit 0, got:\n${baseEmpty.out}`);
    const rEmpty = JSON.parse(baseEmpty.out);
    assert.equal(rEmpty.platform.antigravity, false);
    assert.equal(rEmpty.hooks.agyDeclarative, "ok");

    const cliRes = runIn(fakeProject, { DOCTOR_HOME: cliHome }, ["--root", fakePlugin]);
    assert.equal(cliRes.code, 0, cliRes.out);
    assert.equal(JSON.parse(cliRes.out).platform.antigravity, true);

    const pluginsRes = runIn(fakeProject, { DOCTOR_HOME: pluginsHome }, ["--root", fakePlugin]);
    assert.equal(pluginsRes.code, 0, pluginsRes.out);
    const rPlugins = JSON.parse(pluginsRes.out);
    assert.equal(rPlugins.platform.antigravity, true);
    assert.ok(
      rPlugins.anysearch.duplicates.some((p) => p.includes(path.join(".gemini", "config", "skills", "anysearch"))),
      `expected .gemini/config/skills/anysearch in duplicates: ${JSON.stringify(rPlugins.anysearch.duplicates)}`,
    );
    assert.ok(
      rPlugins.anysearch.duplicates.some((p) => p.includes(path.join(".gemini", "antigravity-cli", "skills", "anysearch-copy"))),
      `expected .gemini/antigravity-cli/skills/anysearch-copy in duplicates: ${JSON.stringify(rPlugins.anysearch.duplicates)}`,
    );

    // 2. 独立健康基线变异测试（与 check-plugin 同口径）
    const hooksPath = path.join(fakePlugin, "hooks.json");
    const scriptPath = path.join(fakePlugin, "guardrail/session-context.mjs");

    // 2a. 删除根级 hooks.json -> missing, exit 1
    rmSync(hooksPath);
    let mut = runIn(fakeProject, { DOCTOR_HOME: emptyHome }, ["--root", fakePlugin]);
    assert.equal(mut.code, 1);
    assert.equal(JSON.parse(mut.out).hooks.agyDeclarative, "missing");

    // 2b. 错误组名 -> invalid, exit 1
    writeFileSync(hooksPath, JSON.stringify({ "other-hook": validRootHooks["spec-dev-session"] }));
    mut = runIn(fakeProject, { DOCTOR_HOME: emptyHome }, ["--root", fakePlugin]);
    assert.equal(mut.code, 1);
    assert.equal(JSON.parse(mut.out).hooks.agyDeclarative, "invalid");

    // 2c. enabled: false -> invalid, exit 1
    writeFileSync(
      hooksPath,
      JSON.stringify({ "spec-dev-session": { ...validRootHooks["spec-dev-session"], enabled: false } }),
    );
    mut = runIn(fakeProject, { DOCTOR_HOME: emptyHome }, ["--root", fakePlugin]);
    assert.equal(mut.code, 1);
    assert.equal(JSON.parse(mut.out).hooks.agyDeclarative, "invalid");

    // 2d. 缺少 --host antigravity -> invalid, exit 1
    writeFileSync(
      hooksPath,
      JSON.stringify({
        "spec-dev-session": {
          enabled: true,
          SessionStart: [{ type: "command", command: "node ./guardrail/session-context.mjs" }],
        },
      }),
    );
    mut = runIn(fakeProject, { DOCTOR_HOME: emptyHome }, ["--root", fakePlugin]);
    assert.equal(mut.code, 1);
    assert.equal(JSON.parse(mut.out).hooks.agyDeclarative, "invalid");

    // 2e. 恢复合法 hooks.json 但删去 guardrail/session-context.mjs -> invalid, exit 1
    writeFileSync(hooksPath, JSON.stringify(validRootHooks));
    rmSync(scriptPath);
    mut = runIn(fakeProject, { DOCTOR_HOME: emptyHome }, ["--root", fakePlugin]);
    assert.equal(mut.code, 1);
    assert.equal(JSON.parse(mut.out).hooks.agyDeclarative, "invalid");

    // 2f. 恢复脚本 -> ok, exit 0
    writeFileSync(scriptPath, 'console.log("decision: skip reason: test");\n');
    const restored = runIn(fakeProject, { DOCTOR_HOME: emptyHome }, ["--root", fakePlugin]);
    assert.equal(restored.code, 0, restored.out);
    assert.equal(JSON.parse(restored.out).hooks.agyDeclarative, "ok");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
