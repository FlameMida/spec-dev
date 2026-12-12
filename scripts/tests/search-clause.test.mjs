import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const EXEMPT = new Set(["using-git-worktrees", "ddd-lifecycle", "wtf"]);
const SKILLS = readdirSync(path.join(repoRoot, "skills"))
  .filter((name) => name !== "anysearch" && !EXEMPT.has(name) && existsSync(path.join(repoRoot, "skills", name, "SKILL.md")))
  .sort();

const CANONICAL = "> **外部搜索统一入口**：外部检索先加载 anysearch skill；不可用再用宿主自带的搜索工具。";

test("应带统一搜索条款的 9 个非 vendored skill 完整覆盖且逐字一致", () => {
  assert.equal(SKILLS.length, 9, `预期 9 个 skill，实际：${SKILLS.join(", ")}`);
  for (const s of SKILLS) {
    const lines = readFileSync(path.join(repoRoot, `skills/${s}/SKILL.md`), "utf8").split("\n");
    assert.ok(lines.includes(CANONICAL), `${s} 缺逐字一致的统一搜索条款`);
  }
});
