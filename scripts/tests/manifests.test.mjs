import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const readJson = (p) => JSON.parse(readFileSync(path.join(repoRoot, p), "utf8"));
const diskSkills = () =>
  readdirSync(path.join(repoRoot, "skills"))
    .filter((name) => existsSync(path.join(repoRoot, "skills", name, "SKILL.md")))
    .sort();
const KEYWORD_ALIASES = {
  "using-git-worktrees": "git-worktrees",
  "test-driven-development": "tdd",
};

test("根级 plugin.json 符合 Agent plugins 1.0.0 必填项", () => {
  const m = readJson("plugin.json");
  assert.ok(typeof m.$schema === "string" && m.$schema.length > 0, "$schema 必填");
  assert.equal(m.name, "spec-dev");
});

test("package.json 声明 pi.skills 指向 skills/", () => {
  const p = readJson("package.json");
  assert.deepEqual(p.pi.skills, ["./skills"]);
});

test("六处版本号一致", () => {
  const agyPath = path.join(repoRoot, ".antigravity-plugin/plugin.json");
  assert.ok(existsSync(agyPath), ".antigravity-plugin/plugin.json 必须存在");
  const versions = [
    readJson(".claude-plugin/plugin.json").version,
    readJson(".claude-plugin/marketplace.json").metadata.version,
    readJson(".codex-plugin/plugin.json").version,
    readJson(".antigravity-plugin/plugin.json").version,
    readJson("plugin.json").version,
    readJson("package.json").version,
  ];
  assert.equal(new Set(versions).size, 1, `版本不一致: ${versions.join(", ")}`);
});

test("Antigravity 清单具备 Marketplace 必需展示字段与本地 1:1 图标", () => {
  const agyPath = path.join(repoRoot, ".antigravity-plugin/plugin.json");
  const logoPath = path.join(repoRoot, "assets/logo.svg");
  assert.ok(existsSync(agyPath), ".antigravity-plugin/plugin.json 必须存在");
  assert.ok(existsSync(logoPath), "assets/logo.svg 必须存在");

  const agy = readJson(".antigravity-plugin/plugin.json");
  assert.equal(agy.$schema, "https://antigravity.google/schemas/v1/plugin.json");
  assert.equal(agy.name, "spec-dev");
  assert.match(agy.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.ok(typeof agy.displayName === "string" && agy.displayName.trim().length > 0, "displayName 必填");
  assert.ok(typeof agy.description === "string" && agy.description.trim().length > 0, "description 必填");
  assert.equal(agy.logo, "assets/logo.svg");
  assert.ok(Array.isArray(agy.suggestedPrompts) && agy.suggestedPrompts.length === 3, "suggestedPrompts 须为恰好 3 条");
  for (const prompt of agy.suggestedPrompts) {
    assert.ok(typeof prompt === "string" && prompt.trim().length > 0, "suggestedPrompts 每条须为非空字符串");
  }
  assert.ok(typeof agy.author?.name === "string" && agy.author.name.trim().length > 0, "author.name 必填");
  assert.ok(typeof agy.license === "string" && agy.license.trim().length > 0, "license 必填");
  assert.ok(Array.isArray(agy.keywords) && agy.keywords.length > 0, "keywords 必填");

  const svg = readFileSync(logoPath, "utf8");
  const svgTag = svg.match(/<svg\b[^>]*>/i);
  assert.ok(svgTag, "assets/logo.svg 必须包含 <svg 根元素");
  const vb = svgTag[0].match(/\bviewBox\s*=\s*["']([^"']+)["']/i);
  assert.ok(vb, "assets/logo.svg 根 <svg> 标签必须声明 viewBox");
  const parts = vb[1].trim().split(/[\s,]+/).map(Number);
  assert.equal(parts.length, 4, `viewBox 应为 4 个数值，实际: ${vb[1]}`);
  assert.ok(parts.every(Number.isFinite), `viewBox 四个坐标须全为合法数值，实际: ${vb[1]}`);
  const [, , width, height] = parts;
  assert.ok(width > 0 && height > 0, "viewBox 宽高须为正数");
  assert.equal(width, height, `logo SVG 须为 1:1 方形，实际 ${width}x${height}`);
  assert.ok(width >= 128, `logo SVG 边长须 >= 128，实际 ${width}`);
});

test("双端 plugin.json（含 Codex longDescription）完整覆盖磁盘全部 13 个 skill", () => {
  const skills = diskSkills();
  assert.equal(skills.length, 13, `预期 13 个 skill，实际 ${skills.length}`);
  const claude = readJson(".claude-plugin/plugin.json");
  const codex = readJson(".codex-plugin/plugin.json");
  for (const skill of skills) {
    const kw = KEYWORD_ALIASES[skill] || skill;
    assert.ok(claude.description.includes(skill), `.claude-plugin/plugin.json description 漏列 ${skill}`);
    assert.ok(claude.keywords.includes(kw) || claude.keywords.includes(skill), `.claude-plugin/plugin.json keywords 漏列 ${skill}`);
    assert.ok(codex.description.includes(skill), `.codex-plugin/plugin.json description 漏列 ${skill}`);
    assert.ok(codex.keywords.includes(kw) || codex.keywords.includes(skill), `.codex-plugin/plugin.json keywords 漏列 ${skill}`);
    assert.ok(codex.interface.longDescription.includes(skill), `.codex-plugin/plugin.json interface.longDescription 漏列 ${skill}`);
  }
  assert.ok(codex.interface.defaultPrompt.some((p) => p.includes("spec-dev status")), "defaultPrompt 须保留 spec-dev status");
  assert.ok(codex.interface.defaultPrompt.some((p) => p.includes("scripts/doctor.mjs")), "defaultPrompt doctor 指引须指向 scripts/doctor.mjs");
});

test("check-openai-sync.mjs --root 无条件校验 trigger-evals description_under_test 与 SKILL.md 同步", (t) => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "spec-dev-openai-sync-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const makeSkill = (name, fmDesc, evalDesc) => {
    const dir = path.join(tmp, "skills", name);
    mkdirSync(path.join(dir, "agents"), { recursive: true });
    mkdirSync(path.join(dir, "evals"), { recursive: true });
    writeFileSync(path.join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: ${fmDesc}\n---\n# ${name}\n`);
    writeFileSync(
      path.join(dir, "agents", "openai.yaml"),
      `interface:\n  display_name: "${name}"\n  short_description: "short"\n  default_prompt: "use"\npolicy:\n  allow_implicit_invocation: true\n`,
    );
    writeFileSync(
      path.join(dir, "evals", "trigger-evals.json"),
      JSON.stringify({ skill_name: name, description_under_test: evalDesc }, null, 2) + "\n",
    );
  };
  makeSkill("single-line", '"Single line description"', "Mismatch single");
  makeSkill("multi-line", ">-\n  First folded line\n  second folded line", "First folded line second folded line");

  const script = path.join(repoRoot, "scripts/check-openai-sync.mjs");
  const failSingle = spawnSync(process.execPath, [script, "--root", tmp], {
    encoding: "utf8",
    env: { ...process.env, SKIP_OPENAI_SYNC_CHECK: "1" },
  });
  assert.notEqual(failSingle.status, 0, "即使 SKIP_OPENAI_SYNC_CHECK=1，单行 description 漂移也必须报错");
  assert.match(failSingle.stderr, /single-line.*trigger-evals\.json/);

  // Fix single-line, break multi-line
  writeFileSync(
    path.join(tmp, "skills/single-line/evals/trigger-evals.json"),
    JSON.stringify({ skill_name: "single-line", description_under_test: "Single line description" }) + "\n",
  );
  writeFileSync(
    path.join(tmp, "skills/multi-line/evals/trigger-evals.json"),
    JSON.stringify({ skill_name: "multi-line", description_under_test: "stale" }) + "\n",
  );
  const failMulti = spawnSync(process.execPath, [script, "--root", tmp], {
    encoding: "utf8",
    env: { ...process.env, SKIP_OPENAI_SYNC_CHECK: "1" },
  });
  assert.notEqual(failMulti.status, 0, "即使 SKIP_OPENAI_SYNC_CHECK=1，多行折叠 description 漂移也必须报错");
  assert.match(failMulti.stderr, /multi-line.*trigger-evals\.json/);

  // Sync both -> passes
  writeFileSync(
    path.join(tmp, "skills/multi-line/evals/trigger-evals.json"),
    JSON.stringify({ skill_name: "multi-line", description_under_test: "First folded line second folded line" }) + "\n",
  );
  const pass = spawnSync(process.execPath, [script, "--root", tmp], {
    encoding: "utf8",
    env: { ...process.env, SKIP_OPENAI_SYNC_CHECK: "1" },
  });
  assert.equal(pass.status, 0, pass.stderr);

  // Real repository trigger-evals must all pass
  const realCheck = spawnSync(process.execPath, [script, "--root", repoRoot], {
    encoding: "utf8",
    env: { ...process.env, SKIP_OPENAI_SYNC_CHECK: "1" },
  });
  assert.equal(realCheck.status, 0, realCheck.stderr);

  // M3: --root followed by a flag token exits with code 2
  const badRoot = spawnSync(process.execPath, [script, "--root", "--other"], { encoding: "utf8" });
  assert.equal(badRoot.status, 2);
});
