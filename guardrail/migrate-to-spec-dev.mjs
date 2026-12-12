#!/usr/bin/env node
// spec-dev 历史产物自动迁移：把历史位置（docs/ 下）的 spec-dev 产物统一搬到项目根目录 .spec-dev/。
//
//   node migrate-to-spec-dev.mjs [--repo <path>] [--dry-run]
//
// 迁移范围（仅 spec-dev 自有约定的历史位置；`.specs/` 属外部约定的兼容位置，不迁移）：
//   docs/YYYY-MM-DD-<feature>/   → .spec-dev/YYYY-MM-DD-<feature>/   （须含 spec/、plan/ 或 acceptance/ 子目录，
//                                                                       避免误搬用户自己的日期命名文档）
//   docs/explorations/           → .spec-dev/explorations/
//   docs/adr/                    → .spec-dev/adr/
//   .spec-dev/glossary.md 是新增产物约定，无已确认的历史位置；不自动迁移 docs/glossary.md。
//
// 行为：
//   · git 仓库优先 `git mv`（保留历史），失败或非 git 环境降级为文件系统 rename；
//   · 迁移后重写被迁 .md 文件内的历史路径引用（docs/<日期-特性>/、docs/adr/、docs/explorations/ → .spec-dev/ 前缀）；
//   · 目标已存在同名目录时跳过并告警（不覆盖、不合并）；
//   · docs/ 迁空后顺手删除空目录；
//   · 不自动 commit——迁移完成后由调用方（安装器提示 / 会话内 agent）提交。
//
// 幂等：无历史产物时静默退出 0；可重复运行。守卫脚本仍识别 docs/ 旧位置兜底（未迁移的旧分支/CI 不失守）。

import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");
const repoIdx = args.indexOf("--repo");
const root = path.resolve(repoIdx !== -1 ? args[repoIdx + 1] : detectRoot());

const docsDir = path.join(root, "docs");
const targetRoot = path.join(root, ".spec-dev");
const FEATURE_DIR_RE = /^\d{4}-\d{2}-\d{2}-[^/]+$/;
const SUBDIR_MARKERS = ["spec", "plan", "acceptance"];

function safeLstat(p) {
  try {
    return lstatSync(p);
  } catch {
    return null;
  }
}

function isRealDir(p) {
  const st = safeLstat(p);
  return Boolean(st && !st.isSymbolicLink() && st.isDirectory());
}

const moves = [];
if (isRealDir(docsDir)) {
  for (const name of readdirSync(docsDir)) {
    const src = path.join(docsDir, name);
    if (!isRealDir(src)) continue;
    const isFeatureDir =
      FEATURE_DIR_RE.test(name) && SUBDIR_MARKERS.some((d) => isRealDir(path.join(src, d)));
    if (isFeatureDir || name === "explorations" || name === "adr") {
      moves.push({ name, src, dst: path.join(targetRoot, name) });
    }
  }
}

if (moves.length === 0) process.exit(0); // 无历史产物，静默通过

log(`[spec-dev migrate] ${moves.length} legacy artifact dir(s) under docs/ → .spec-dev/ / 检测到 ${moves.length} 个历史产物目录，迁移到 .spec-dev/：`);
if (!DRY) {
  const targetStat = safeLstat(targetRoot);
  if (targetStat && (targetStat.isSymbolicLink() || !targetStat.isDirectory())) {
    process.stderr.write(`[spec-dev migrate] refusing to migrate into non-directory or symlinked target: ${targetRoot}\n`);
    process.exit(1);
  }
}
// 第一遍：仅执行目录迁移并记录实际成功迁走的目录集合
const movedItems = [];
const movedNames = new Set();
for (const m of moves) {
  const relSrc = `docs/${m.name}`;
  const relDst = `.spec-dev/${m.name}`;
  if (safeLstat(m.dst)) {
    log(`  ! ${relSrc} skipped: ${relDst} already exists — merge manually / 目标已存在，跳过（请手工合并）`);
    continue;
  }
  if (DRY) {
    log(`  · [dry-run] ${relSrc} → ${relDst}`);
    continue;
  }
  mkdirSync(targetRoot, { recursive: true });
  try {
    execFileSync("git", ["-C", root, "mv", relSrc, relDst], { stdio: "pipe" });
  } catch {
    // 非 git 仓库 / 目录未跟踪：降级为文件系统迁移
    renameSync(m.src, m.dst);
  }
  movedItems.push(m);
  movedNames.add(m.name);
  log(`  · ${relSrc} → ${relDst}`);
}

// 第二遍：仅针对实际成功迁走的目录名称构建转义正则并重写被迁目录内的 .md 引用，
// 跳过所有软链，且不触碰外部 URL、前缀拼接词或被跳过的目录。
if (!DRY && movedItems.length > 0) {
  const escaped = [...movedNames]
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const refRe = new RegExp(`(?<![:\\w/-])docs\\/(?=(?:${escaped.join("|")})(?:\\/|(?![\\w.-])))`, "g");
  for (const m of movedItems) {
    rewriteRefs(m.dst, refRe);
  }
  try {
    // 只剩 .DS_Store 之类系统垃圾文件时一并清掉，让空 docs/ 目录可删除
    const leftovers = readdirSync(docsDir);
    if (leftovers.every((n) => n === ".DS_Store" || n === "Thumbs.db")) {
      for (const n of leftovers) unlinkSync(path.join(docsDir, n));
      rmdirSync(docsDir);
    }
  } catch {
    // docs/ 还有别的内容或删除失败，保留即可
  }
  log(`[spec-dev migrate] done — review and commit (suggested: chore(spec-dev): migrate artifacts to .spec-dev/). / 迁移完成，请检查后提交。`);
}

// 重写被迁 .md 文件内的历史路径引用；全链路使用 lstatSync，跳过一切软链。
function rewriteRefs(dir, refRe) {
  for (const entry of readdirSync(dir)) {
    const p = path.join(dir, entry);
    const st = safeLstat(p);
    if (!st || st.isSymbolicLink()) continue;
    if (st.isDirectory()) {
      rewriteRefs(p, refRe);
      continue;
    }
    if (!st.isFile() || !entry.endsWith(".md")) continue;
    const body = readFileSync(p, "utf8");
    const next = body.replace(refRe, ".spec-dev/");
    if (next !== body) writeFileSync(p, next);
  }
}

function detectRoot() {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  } catch {
    return process.cwd();
  }
}

function log(msg) {
  process.stdout.write(msg + "\n");
}
