#!/usr/bin/env node
// spec-dev 会话上下文注入：SessionStart hook 调用（Claude Code、Codex 与 Antigravity 通用）。
// stdout 会作为附加上下文注入会话，让未安装 spec-dev 插件的接手者也知道本仓库的流程义务；
// 同时做守卫健康自检——git 闸门未启用时，明确要求会话内的 agent 当场修复（会话自愈）。
import { execFileSync } from "node:child_process";
import { closeSync, constants, existsSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseFrontmatter } from "./lib/spec-data.mjs";

const cliArgs = process.argv.slice(2);
let EXPLAIN = false;
let host = "default";
for (let i = 0; i < cliArgs.length; i++) {
  const arg = cliArgs[i];
  if (arg === "--explain") {
    EXPLAIN = true;
  } else if (arg === "--host") {
    const val = cliArgs[i + 1];
    if (!val || val.startsWith("--") || !["default", "antigravity"].includes(val)) {
      console.error(`Invalid or missing value for --host: ${val ?? "(missing)"}`);
      process.exit(2);
    }
    host = val;
    i++;
  } else {
    console.error(`Unknown option: ${arg}`);
    process.exit(2);
  }
}

const IS_AGY = host === "antigravity";

// --explain：去静默诊断模式（doctor 重放用）——输出一行注入决策与原因后退出，
// 只读不写盘，不注入完整上下文；默认模式的静默语义（不污染会话）保持不变；
// Antigravity 模式遵守官方退出码 0 + JSON stdout 契约（跳过输出 {}）。
const decide = (decision, reason) => {
  if (EXPLAIN) {
    console.log(`decision: ${decision} reason: ${reason}`);
  } else if (IS_AGY && decision === "skip") {
    console.log("{}");
  }
  process.exit(0);
};

// 一次性解析 stdin JSON（含 session_id/conversationId、source、cwd、workspacePaths），避免多处重复读取 fd 0。
let event = {};
try {
  if (!process.stdin.isTTY) {
    const rawStdin = readFileSync(0, "utf8");
    if (rawStdin.trim()) event = JSON.parse(rawStdin) || {};
  }
} catch {
  // 无 stdin 或非 JSON：按默认空事件处理
}

// 与 check-spec-drift.mjs 的五条 glob 逐字对齐——注入侧与拦截侧对 spec 的认定必须一致
const SPEC_PATTERNS = [
  ".spec-dev/**/spec/*-design.md",
  ".spec-dev/**/*-design.md",
  "docs/**/spec/*-design.md",
  "docs/**/*-design.md",
  ".specs/**/*.md",
];

let candidateDirs = [];
if (IS_AGY) {
  const seen = new Set();
  const rawCandidates = [
    event?.cwd,
    ...(Array.isArray(event?.workspacePaths) ? event.workspacePaths : []),
  ];
  for (const dir of rawCandidates) {
    if (typeof dir === "string" && dir.trim()) {
      const trimmed = dir.trim();
      if (!seen.has(trimmed)) {
        seen.add(trimmed);
        candidateDirs.push(trimmed);
      }
    }
  }
  // Antigravity 空工作区会话绝不回退到 process.cwd()（防止误注入插件源码仓自身 spec）
  if (candidateDirs.length === 0) {
    decide("skip", "no workspace path in Antigravity event / Antigravity 事件未提供工作区路径");
  }
} else {
  candidateDirs = [typeof event?.cwd === "string" && event.cwd.trim() ? event.cwd : process.cwd()];
}

let root = "";
let specs = [];
let sawGitRepo = false;
const checkedRoots = new Set();
for (const startCwd of candidateDirs) {
  let candidateRoot = "";
  try {
    candidateRoot = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: startCwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch {
    continue;
  }
  if (!candidateRoot) continue;
  sawGitRepo = true;
  if (checkedRoots.has(candidateRoot)) continue;
  checkedRoots.add(candidateRoot);
  try {
    const found = execFileSync("git", ["ls-files", ...SPEC_PATTERNS], {
      cwd: candidateRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    })
      .split("\n")
      .filter(Boolean);
    if (found.length > 0) {
      root = candidateRoot;
      specs = found;
      break;
    }
  } catch {
    continue;
  }
}

if (!sawGitRepo) decide("skip", "not a git repo / 非 git 仓库");
if (specs.length === 0) decide("skip", "no tracked spec under .spec-dev|docs|.specs / 无已跟踪 spec");

function isPosixOwnerCheck() {
  return process.platform !== "win32" && typeof process.getuid === "function";
}

// 先 lstatSync 检查目录本身是否为真实目录（拒绝软链）；仅在 ENOENT 且允许写盘时以 0700 创建并复查。
function ensureSafeStateDir(dir, allowCreate) {
  let st;
  try {
    st = lstatSync(dir);
  } catch (err) {
    if (err?.code !== "ENOENT" || !allowCreate) return false;
    try {
      mkdirSync(dir, { mode: 0o700 });
    } catch (mkdirErr) {
      if (mkdirErr?.code !== "EEXIST") return false;
    }
    try {
      st = lstatSync(dir);
    } catch {
      return false;
    }
  }
  if (st.isSymbolicLink() || !st.isDirectory()) return false;
  if (isPosixOwnerCheck() && (st.uid !== process.getuid() || (st.mode & 0o077) !== 0)) return false;
  return true;
}

function inspectMarker(marker) {
  let st;
  try {
    st = lstatSync(marker);
  } catch (err) {
    return err?.code === "ENOENT" ? "missing" : "unsafe";
  }
  if (st.isSymbolicLink() || !st.isFile()) return "unsafe";
  if (isPosixOwnerCheck() && (st.uid !== process.getuid() || (st.mode & 0o077) !== 0)) return "unsafe";
  return "ok";
}

// 同一会话去重：宿主以 stdin JSON 传 session_id 与 source；
// 同 source 在 60 秒内双注册（插件 hook + 仓库 hook）去重，跨 source（compact/clear/resume）立即重注；
// --explain 只读不写盘，只检查已有标记以保持同输入同决策。
const sessionId =
  typeof event?.session_id === "string" && event.session_id
    ? event.session_id
    : typeof event?.conversationId === "string"
      ? event.conversationId
      : "";
const curSource = typeof event?.source === "string" && event.source.trim() ? event.source.trim() : "startup";
if (/^[\w.-]{1,128}$/.test(sessionId) && sessionId !== "." && sessionId !== "..") {
  const uidTag = typeof process.getuid === "function" ? String(process.getuid()) : "user";
  const stateDir = process.env.SPEC_DEV_SESSION_STATE_DIR || path.join(os.tmpdir(), `spec-dev-session-${uidTag}`);
  if (ensureSafeStateDir(stateDir, !EXPLAIN)) {
    const marker = path.join(stateDir, `session-${sessionId}`);
    const markerState = inspectMarker(marker);
    if (markerState === "ok") {
      try {
        const content = readFileSync(marker, "utf8").trim();
        const sep = content.indexOf(":");
        const ts = Number(sep === -1 ? content : content.slice(0, sep));
        const prevSource = sep === -1 ? "startup" : content.slice(sep + 1) || "startup";
        const age = Date.now() - ts;
        if (Number.isFinite(age) && age >= 0 && age < 60_000 && prevSource === curSource) {
          decide("skip", "duplicate SessionStart in the same session / 同一会话重复注入");
        }
      } catch {
        // 不可读：不去重
      }
    }
    if (!EXPLAIN && markerState !== "unsafe") {
      try {
        const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW || 0);
        const fd = openSync(marker, flags, 0o600);
        try {
          writeFileSync(fd, `${Date.now()}:${curSource}`);
        } finally {
          closeSync(fd);
        }
      } catch {
        // 写不了标记就不去重
      }
    }
  }
}

// 状态细分计数：复用 ./lib/spec-data.mjs 的 parseFrontmatter，与守卫解析完全一致（含 CRLF）。
const statusCount = { active: 0, superseded: 0 };
const unknownStatus = new Map(); // 非法枚举值 → 计数（draft 合法但不入细分；delivered/completed 等误用要显式告警）
for (const rel of specs) {
  try {
    const text = readFileSync(path.join(root, rel), "utf8");
    const status = parseFrontmatter(text)?.spec_dev?.status;
    if (!status || typeof status !== "string") continue;
    if (Object.hasOwn(statusCount, status)) statusCount[status] += 1;
    else if (status !== "draft") unknownStatus.set(status, (unknownStatus.get(status) || 0) + 1);
  } catch {
    // 单文件读取失败不影响注入
  }
}

// —— 守卫健康自检 ——
const issues = [];
try {
  let hooksPath = "";
  try {
    hooksPath = execFileSync("git", ["config", "--get", "core.hooksPath"], {
      cwd: root,
      encoding: "utf8",
    }).trim();
  } catch {
    // 未设置
  }
  const nativeRealpath = typeof realpathSync.native === "function" ? realpathSync.native : realpathSync;
  const real = (p) => { try { return nativeRealpath(p); } catch { return p; } };
  const githooks = path.join(root, ".githooks");
  // worktree 中 hooksPath 常指向主工作区的 .githooks（git-common-dir 的上级），同样视为已启用
  let mainGithooks = githooks;
  try {
    const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: root, encoding: "utf8" }).trim();
    mainGithooks = path.join(path.dirname(common), ".githooks");
  } catch { /* 取不到 common dir 就只比较本工作区 */ }
  const resolved = real(path.resolve(root, hooksPath || ""));
  if (existsSync(path.join(githooks, "pre-commit")) && resolved !== real(githooks) && resolved !== real(mainGithooks)) {
    issues.push(
      "git gate not enabled: versioned hooks (.githooks/) exist but core.hooksPath does not point to them; run `git config core.hooksPath .githooks` now, then continue. / git 闸门未启用：仓库带有版本化 hooks（.githooks/），但 core.hooksPath 未指向它。请立即执行 `git config core.hooksPath .githooks` 修复，再继续其他工作。",
    );
  }
  const guardRel = "scripts/spec-dev/check-spec-drift.mjs";
  const referencesGuard = [".githooks/pre-commit", ".githooks/pre-push", ".claude/settings.json", ".codex/hooks.json", ".agents/hooks.json"]
    .some((f) => existsSync(path.join(root, f)) && readFileSync(path.join(root, f), "utf8").includes(guardRel));
  if (referencesGuard && !existsSync(path.join(root, guardRel))) {
    issues.push(
      "guard script scripts/spec-dev/check-spec-drift.mjs missing: drift guard incomplete; re-run the installer (node guardrail/install.mjs). / 守卫脚本 scripts/spec-dev/check-spec-drift.mjs 缺失：漂移守卫不完整，请重新运行安装器（node guardrail/install.mjs）。",
    );
  }

} catch {
  // 自检失败不阻塞上下文注入
}
if (unknownStatus.size > 0) {
  const detail = [...unknownStatus].map(([v, n]) => `${v}×${n}`).join(", ");
  issues.push(
    `unknown spec status value(s): ${detail} — not in draft|active|superseded, so these specs are NOT guarded. Fix them now: use active for current specs, or superseded (with superseded_by filled) for replaced ones. / 检测到未知 status 值（${detail}）——不在 draft|active|superseded 枚举内，这些 spec 不受守卫保护；请立即修正：现行 spec 用 active，已被取代的用 superseded 并填写 superseded_by。`,
  );
}
const health = issues.length ? `\n${issues.map((i) => `- ⚠ ${i}`).join("\n")}` : "";

if (EXPLAIN) {
  decide(
    "inject",
    `${specs.length} spec(s), ${statusCount.active} active, ${statusCount.superseded} superseded${issues.length ? `, ${issues.length} health issue(s)` : ""}`,
  );
}

const context =
  statusCount.active > 0
    ? `[spec-dev workflow notice / spec-dev 流程提示] This repository uses spec-driven development / 本仓库采用 spec 驱动开发（spec-dev 工作流）:
- Existing spec/plan artifacts live under .spec-dev/ (${specs.length} spec(s): ${statusCount.active} active, ${statusCount.superseded} superseded); legacy ones under docs/ remain readable in place; migrate only under explicit authorization. / 现有 spec/plan 产物位于 .spec-dev/<日期-特性>/ 目录（共 ${specs.length} 份 spec：${statusCount.active} active, ${statusCount.superseded} superseded）；docs/ 历史位置的产物按原位读取；迁移须有明确授权。
- Before changing code, check the owning feature's spec; behavior changes covered by an active guarded spec must update its requirements in the same commit (default one-page specs without frontmatter freeze as historical reference after delivery). / 修改代码前，先查看其所属特性的 spec；涉及 active 守卫 spec 的行为变更必须同步更新其行为规范并与代码同一提交（无 frontmatter 的默认一页 spec 交付后冻结为历史参考）。
- The drift guard (PreToolUse / pre-commit / pre-push / CI) blocks code changes that skip active spec sync; update the spec first, then the code. Claude Stop only warns; explicit --worktree audits remain strict. / 漂移守卫（PreToolUse / pre-commit / pre-push / CI）会拦截"改代码不同步 active spec"的操作；先改 spec 再改代码即放行。Claude Stop 仅提醒，显式 --worktree 审计仍严格检查。
- With the spec-dev plugin installed, use requirement-analysis / writing-plans / executing-plans; otherwise honor the sync obligations above. / 若安装了 spec-dev 插件，请用 requirement-analysis / writing-plans / executing-plans 工作流开展开发；未安装时，至少遵守上述同步义务。${health}`
    : `[spec-dev workflow notice / spec-dev 流程提示] This repository uses spec-driven development / 本仓库采用 spec 驱动开发（spec-dev 工作流）:
- Existing spec/plan artifacts live under .spec-dev/ (${specs.length} spec(s): 0 active, ${statusCount.superseded} superseded); legacy ones under docs/ remain readable in place; migrate only under explicit authorization. / 现有 spec/plan 产物位于 .spec-dev/<日期-特性>/ 目录（共 ${specs.length} 份 spec：0 active, ${statusCount.superseded} superseded）；docs/ 历史位置的产物按原位读取；迁移须有明确授权。
- Currently 0 active guarded specs: default one-page specs without frontmatter are frozen as historical reference after delivery and do not need to be updated when code changes (only specs with spec_dev.covers and status: active require same-commit sync). / 当前无 active 守卫 spec；无 frontmatter 的一页 spec 交付后冻结为历史参考，修改代码无需回改同步（启用了 spec_dev.covers 且 status: active 的 spec 才需同提交同步）。
- With the spec-dev plugin installed, use requirement-analysis / writing-plans / executing-plans for new features or changes with design space. / 若安装了 spec-dev 插件，新功能或有设计空间的变更请用 requirement-analysis / writing-plans / executing-plans 工作流开展开发。${health}`;

if (IS_AGY) {
  console.log(JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: context } }] }));
} else {
  // Codex treats '['-prefixed text as JSON. Use the context envelope shared with
  // Claude Code; keep --explain and silent skip branches outside this protocol.
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: context } }));
}
