import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, symlinkSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const script = path.join(repoRoot, "guardrail/session-context.mjs");

test("Scenario: 非 git 目录的静默跳过去静默化（--explain 给出原因）", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "nogit-"));
  try {
    const out = execFileSync("node", [script, "--explain"], { cwd: dir, encoding: "utf8" });
    assert.match(out, /decision: skip/);
    assert.match(out, /not a git repo|非 git 仓库/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("git 仓库但无已跟踪 spec 时给出跳过原因", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "nospec-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: dir });
    const out = execFileSync("node", [script, "--explain"], { cwd: dir, encoding: "utf8" });
    assert.match(out, /decision: skip/);
    assert.match(out, /no tracked spec|无已跟踪 spec/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("合成仓库有已跟踪 spec 时 --explain 报告 inject 决策而不输出完整注入文本", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "tracked-spec-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: dir });
    const rel = ".spec-dev/demo/spec/demo-design.md";
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), "---\nspec_dev:\n  status: active\n---\n# Synthetic spec\n");
    execFileSync("git", ["add", "--", rel], { cwd: dir });
    const out = execFileSync("node", [script, "--explain"], { cwd: dir, encoding: "utf8" });
    assert.match(out, /decision: inject/);
    assert.ok(!out.includes("[spec-dev workflow notice"), "--explain 不应输出完整注入文本");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("默认模式行为不变（非 git 静默退出 0 且零输出）", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "silent-"));
  try {
    const out = execFileSync("node", [script], { cwd: dir, encoding: "utf8" });
    assert.equal(out, "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('tracked legacy specs remain readable and are not treated as migration failures',()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'legacy-context-'));
 try {
  execFileSync('git',['init','-q'],{cwd:dir});
  const rel='docs/2026-01-01-demo/spec/demo-design.md';
  const body='---\nspec_dev:\n  status: active\n---\n# Legacy contract\n';
  mkdirSync(path.dirname(path.join(dir,rel)),{recursive:true});writeFileSync(path.join(dir,rel),body);
  execFileSync('git',['add','--',rel],{cwd:dir});
  const out=execFileSync('node',[script,'--explain'],{cwd:dir,encoding:'utf8'});
  assert.match(out,/decision: inject/);assert.match(out,/1 active/);assert.doesNotMatch(out,/health issue/);
  assert.equal(readFileSync(path.join(dir,rel),'utf8'),body);assert.equal(existsSync(path.join(dir,'.spec-dev')),false);
 } finally {rmSync(dir,{recursive:true,force:true});}
});

const trackedRepo = (dir) => {
  execFileSync("git", ["init", "-q"], { cwd: dir });
  const rel = ".spec-dev/demo/spec/demo-design.md";
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  writeFileSync(path.join(dir, rel), "---\nspec_dev:\n  status: active\n---\n# Synthetic spec\n");
  execFileSync("git", ["add", "--", rel], { cwd: dir });
};
test("S9.1 绝对路径 hooksPath 不误报，未引用守卫不告警", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "abs-hooks-"));
  try {
    trackedRepo(dir);
    mkdirSync(path.join(dir, ".githooks")); writeFileSync(path.join(dir, ".githooks", "pre-commit"), "#!/bin/sh\nexit 0\n");
    execFileSync("git", ["config", "core.hooksPath", path.join(dir, ".githooks")], { cwd: dir });
    const out = execFileSync("node", [script, "--explain"], { cwd: dir, encoding: "utf8" });
    assert.match(out, /decision: inject/); assert.doesNotMatch(out, /health issue/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("S9.2 引用守卫但脚本缺失仍告警", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ref-guard-"));
  try {
    trackedRepo(dir);
    mkdirSync(path.join(dir, ".claude")); writeFileSync(path.join(dir, ".claude", "settings.json"), JSON.stringify({ hooks: { Stop: [{ hooks: [{ command: "node scripts/spec-dev/check-spec-drift.mjs --worktree" }] }] } }));
    const out = execFileSync("node", [script, "--explain"], { cwd: dir, encoding: "utf8" });
    assert.match(out, /1 health issue/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("S9.3 同一 session_id 同源 60s 内去重，且 --explain 只读不写盘", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "dedupe-"));
  const stateDir = path.join(dir, "session-state");
  const id = `t-${process.pid}-${Date.now()}`;
  const run = (extraArgs = [], payload = { session_id: id, source: "startup" }) =>
    execFileSync("node", [script, ...extraArgs], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, SPEC_DEV_SESSION_STATE_DIR: stateDir },
      input: JSON.stringify(payload),
    });
  try {
    trackedRepo(dir);
    // --explain 在写盘前连续执行两次均报告 inject，且绝不创建状态目录或标记文件
    assert.match(run(["--explain"]), /decision: inject/);
    assert.match(run(["--explain"]), /decision: inject/);
    assert.equal(existsSync(stateDir), false, "--explain must not create stateDir or write markers");

    // 紧随其后的真实 startup 正常注入，第二次同源 startup 被去重为空
    const first = run();
    assert.match(JSON.parse(first).hookSpecificOutput.additionalContext, /1 spec\(s\): 1 active/);
    assert.equal(run(), "", "second startup in same session within 60s must be deduplicated");
    assert.match(run(["--explain"]), /decision: skip.*duplicate/, "--explain must report skip for an active marker");

    // 窗口到期（120 秒前）后：--explain 仍只读，真实 startup 重新注入
    const marker = path.join(stateDir, `session-${id}`);
    writeFileSync(marker, `${Date.now() - 120_000}:startup`, { mode: 0o600 });
    assert.match(run(["--explain"]), /decision: inject/, "expired marker should explain inject");
    assert.match(run(["--explain"]), /decision: inject/, "repeated --explain must not write marker");
    assert.match(JSON.parse(run()).hookSpecificOutput.additionalContext, /1 active/, "expired marker allows real re-injection");

    // 标记内容损坏后允许重新注入，重新注入后 60 秒内同源再次跳过
    writeFileSync(marker, "garbage", { mode: 0o600 });
    assert.match(run(["--explain"]), /decision: inject/, "corrupt marker should explain inject");
    assert.match(JSON.parse(run()).hookSpecificOutput.additionalContext, /1 active/, "corrupt marker allows real re-injection");
    assert.equal(run(), "", "fresh injection re-arms 60s same-source deduplication");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("compact, clear and resume within 60s re-inject once while deduplicating dual hooks of the same source", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "source-dedupe-"));
  const stateDir = path.join(dir, "session-state");
  const id = `src-${process.pid}-${Date.now()}`;
  const run = (source) =>
    execFileSync("node", [script], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, SPEC_DEV_SESSION_STATE_DIR: stateDir },
      input: JSON.stringify({ session_id: id, source }),
    });
  try {
    trackedRepo(dir);
    assert.ok(JSON.parse(run("startup")).hookSpecificOutput.additionalContext.includes("1 active"));
    assert.equal(run("startup"), "");
    for (const source of ["compact", "clear", "resume"]) {
      const injected = run(source);
      assert.ok(injected.length > 0, `${source} must re-inject immediately even within 60s of prior source`);
      assert.match(JSON.parse(injected).hookSpecificOutput.additionalContext, /1 active/);
      assert.equal(run(source), "", `duplicate ${source} within 60s must be deduplicated`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("zero active specs notice distinguishes frozen one-page specs from active guarded specs", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "zero-active-"));
  const stateDir = path.join(dir, "session-state");
  try {
    execFileSync("git", ["init", "-q"], { cwd: dir });
    const plain = ".spec-dev/2026-01-01-01-plain/spec/plain-design.md";
    const old = ".spec-dev/2026-01-02-01-old/spec/old-design.md";
    mkdirSync(path.dirname(path.join(dir, plain)), { recursive: true });
    mkdirSync(path.dirname(path.join(dir, old)), { recursive: true });
    writeFileSync(path.join(dir, plain), "# Plain One-Page Spec\n\nNo frontmatter.\n");
    writeFileSync(path.join(dir, old), "---\r\nspec_dev:\r\n  status: superseded\r\n---\r\n# Old\r\n");
    execFileSync("git", ["add", "--", plain, old], { cwd: dir });

    const out = execFileSync("node", [script], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, SPEC_DEV_SESSION_STATE_DIR: stateDir },
      input: JSON.stringify({ session_id: "zero-active", source: "startup" }),
    });
    const ctx = JSON.parse(out).hookSpecificOutput.additionalContext;
    assert.match(ctx, /2 spec\(s\): 0 active, 1 superseded/);
    assert.match(ctx, /冻结|frozen/i);
    assert.doesNotMatch(ctx, /漂移守卫（PreToolUse|漂移守卫会拦截|blocks code changes/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("symlinked state directory, dot/dotdot session_id, and event.cwd are handled safely", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "safe-state-"));
  const outer = mkdtempSync(path.join(tmpdir(), "outside-cwd-"));
  const realTarget = path.join(dir, "real-target");
  const symlinkState = path.join(dir, "symlink-state");
  const safeState = path.join(dir, "safe-state");
  try {
    trackedRepo(dir);
    // CRLF active spec is also parsed accurately via spec-data.mjs
    const rel = ".spec-dev/demo/spec/demo-design.md";
    writeFileSync(path.join(dir, rel), "---\r\nspec_dev:\r\n  status: active\r\n---\r\n# CRLF spec\r\n");
    mkdirSync(realTarget, { recursive: true });
    symlinkSync(realTarget, symlinkState);

    // 1) Symlinked stateDir must never be followed for marker writes
    const symOut = execFileSync("node", [script], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, SPEC_DEV_SESSION_STATE_DIR: symlinkState },
      input: JSON.stringify({ session_id: "sym-test", source: "startup" }),
    });
    assert.match(JSON.parse(symOut).hookSpecificOutput.additionalContext, /1 active/);
    assert.deepEqual(readdirSync(realTarget), [], "symlinked stateDir must not be written through");

    // 2) '.' and '..' session_id must not traverse outside stateDir
    for (const badId of [".", ".."]) {
      const out = execFileSync("node", [script], {
        cwd: dir,
        encoding: "utf8",
        env: { ...process.env, SPEC_DEV_SESSION_STATE_DIR: safeState },
        input: JSON.stringify({ session_id: badId, source: "startup" }),
      });
      assert.match(JSON.parse(out).hookSpecificOutput.additionalContext, /1 active/);
    }
    assert.equal(existsSync(safeState), false, "dot/dotdot session_id must not create markers");

    // 3) Process cwd outside repo while stdin event.cwd points to repo
    const cwdExplain = execFileSync("node", [script, "--explain"], {
      cwd: outer,
      encoding: "utf8",
      env: { ...process.env, SPEC_DEV_SESSION_STATE_DIR: safeState },
      input: JSON.stringify({ cwd: dir, source: "startup" }),
    });
    assert.match(cwdExplain, /decision: inject.*1 active/);
    const cwdOut = execFileSync("node", [script], {
      cwd: outer,
      encoding: "utf8",
      env: { ...process.env, SPEC_DEV_SESSION_STATE_DIR: safeState },
      input: JSON.stringify({ cwd: dir, source: "startup" }),
    });
    assert.match(JSON.parse(cwdOut).hookSpecificOutput.additionalContext, /1 active/);

    // M4: prototype property name as spec status must be reported as unknown status health issue
    writeFileSync(path.join(dir, rel), "---\nspec_dev:\n  status: toString\n---\n# Bad status\n");
    const protoExplain = execFileSync("node", [script, "--explain"], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, SPEC_DEV_SESSION_STATE_DIR: safeState },
    });
    assert.match(protoExplain, /1 health issue/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(outer, { recursive: true, force: true });
  }
});
test("S9.4 worktree 内 hooksPath 指向主工作区 .githooks 不误报", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "wt-hooks-"));
  try {
    trackedRepo(dir);
    mkdirSync(path.join(dir, ".githooks")); writeFileSync(path.join(dir, ".githooks", "pre-commit"), "#!/bin/sh\nexit 0\n");
    execFileSync("git", ["add", "--", ".githooks/pre-commit"], { cwd: dir });
    execFileSync("git", ["-c", "user.email=t@example.invalid", "-c", "user.name=t", "commit", "-qm", "init"], { cwd: dir });
    execFileSync("git", ["config", "core.hooksPath", path.join(dir, ".githooks")], { cwd: dir });
    const wt = path.join(dir, "wt");
    execFileSync("git", ["worktree", "add", "-q", wt, "-b", "wt"], { cwd: dir });
    const out = execFileSync("node", [script, "--explain"], { cwd: wt, encoding: "utf8" });
    assert.match(out, /decision: inject/); assert.doesNotMatch(out, /health issue/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
