import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validate, validateFileAgainstSchema } from "../validate-output.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const script = path.join(repoRoot, "scripts/validate-output.mjs");
const good = JSON.parse(readFileSync(path.join(repoRoot, "plugin.json"), "utf8"));

const run = (data) => {
  const dir = mkdtempSync(path.join(tmpdir(), "vk-"));
  const file = path.join(dir, "plugin.json");
  writeFileSync(file, JSON.stringify(data));
  try {
    const out = execFileSync("node", [script, "agent-plugin-1.0.0", file], { encoding: "utf8" });
    rmSync(dir, { recursive: true, force: true });
    return { code: 0, out };
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    return { code: e.status ?? 1, out: (e.stdout ?? "") + (e.stderr ?? "") };
  }
};

test("Scenario: 官方 schema 的 const/pattern/additionalProperties 判别约束生效", () => {
  // 基线：真实 plugin.json 通过
  assert.equal(run(good).code, 0);
  // const 违反：$schema 值写错仍通过 = 校验空洞
  assert.equal(run({ ...good, $schema: "https://example.com/wrong" }).code, 1);
  // pattern 违反：name 含空格与大写
  assert.equal(run({ ...good, name: "Bad Name!!" }).code, 1);
  // additionalProperties:false 违反：塞入 schema 外的键
  assert.equal(run({ ...good, skills: "./skills" }).code, 1);
});

test("Scenario: maxLength 判别约束生效", () => {
  assert.equal(run({ ...good, name: "a".repeat(65) }).code, 1);
});

test("validate 支持 integer、运行期值类型子约束、Object.hasOwn 与键序无关的 const/enum", () => {
  // integer 类型与 minimum/maximum
  let errors = [];
  validate(3, { type: "integer", minimum: 1, maximum: 5 }, "$", errors);
  assert.deepEqual(errors, []);

  errors = [];
  validate(3.5, { type: "integer", minimum: 1, maximum: 5 }, "$", errors);
  assert.equal(errors.length, 1);

  errors = [];
  validate(0, { type: "integer", minimum: 1, maximum: 5 }, "$", errors);
  assert.equal(errors.length, 1);

  // 无 type 的 if/then 分支按运行期值类型应用子约束
  const condSchema = {
    type: "object",
    if: { properties: { mode: { const: "strict" } }, required: ["mode"] },
    then: { properties: { count: { minimum: 10 }, tag: { minLength: 3 } }, required: ["count"] },
  };
  errors = [];
  validate({ mode: "strict", count: 2, tag: "a" }, condSchema, "$", errors);
  assert.equal(errors.length, 2, `typeless then branch constraints must apply: ${JSON.stringify(errors)}`);

  // Object.hasOwn：不把原型上的 toString / constructor 当成字段存在
  errors = [];
  validate({}, { type: "object", required: ["toString", "constructor"], properties: { toString: { type: "string" } } }, "$", errors);
  assert.equal(errors.length, 2, `prototype keys must not satisfy required: ${JSON.stringify(errors)}`);

  // 键序无关的 const 与 enum，且 enum 报错输出 JSON 字面量而非 [object Object]
  errors = [];
  validate({ b: 2, a: { y: 1, x: 0 } }, { const: { a: { x: 0, y: 1 }, b: 2 } }, "$", errors);
  assert.deepEqual(errors, []);

  errors = [];
  validate({ b: 2, a: 1 }, { enum: [{ a: 1, b: 2 }, { c: 3 }] }, "$", errors);
  assert.deepEqual(errors, []);

  errors = [];
  validate({ a: 9 }, { enum: [{ a: 1, b: 2 }] }, "$", errors);
  assert.equal(errors.length, 1);
  assert.doesNotMatch(errors[0].expected, /\[object Object\]/);
  assert.match(errors[0].expected, /"a":1/);

  // validateFileAgainstSchema 对真实 plugin.json 返回空错误
  assert.deepEqual(validateFileAgainstSchema("agent-plugin-1.0.0", path.join(repoRoot, "plugin.json")), []);
});

test("check-plugin.mjs --root 无条件调用 agent-plugin-1.0.0 校验根级 plugin.json", (t) => {
  for (const badPlugin of [
    { ...good, name: "Bad Name!!", version: "1.0.0" },
    { ...good, version: "1.0.0", unexpectedTopLevel: true },
  ]) {
    const dir = mkdtempSync(path.join(tmpdir(), "check-plugin-schema-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const put = (rel, body) => {
      const p = path.join(dir, rel);
      mkdirSync(path.dirname(p), { recursive: true });
      writeFileSync(p, body);
    };
    put("plugin.json", JSON.stringify(badPlugin, null, 2) + "\n");
    put(".claude-plugin/plugin.json", JSON.stringify({ name: "spec-dev", version: "1.0.0" }));
    put(".claude-plugin/marketplace.json", JSON.stringify({ metadata: { version: "1.0.0" }, plugins: [{ name: "spec-dev", skills: ["./skills/demo"] }] }));
    put(".codex-plugin/plugin.json", JSON.stringify({ name: "spec-dev", version: "1.0.0" }));
    put("package.json", JSON.stringify({ name: "spec-dev", version: "1.0.0" }));
    put("skills/demo/SKILL.md", "---\nname: demo\ndescription: demo\n---\n# Demo\n");
    const res = spawnSync(process.execPath, [path.join(repoRoot, "scripts/check-plugin.mjs"), "--root", dir], { encoding: "utf8" });
    assert.notEqual(res.status, 0, `invalid plugin.json must fail check-plugin.mjs: ${JSON.stringify(badPlugin)}`);
  }
});

test("validate-output.mjs 经由软链路径作为 CLI 启动时仍正常执行 main()", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "vo-symlink-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const link = path.join(dir, "validate-output-link.mjs");
  symlinkSync(script, link);
  const res = spawnSync(process.execPath, [link, "agent-plugin-1.0.0", path.join(repoRoot, "plugin.json")], { encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).ok, true);
});
