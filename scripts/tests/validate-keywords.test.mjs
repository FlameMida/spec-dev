import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

const VALID_SVG_128 = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#2563EB"/></svg>\n';

function createCheckPluginFixture(t, overrides = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "check-plugin-schema-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const put = (rel, body) => {
    const p = path.join(dir, rel);
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, body);
  };
  const rootPlugin = overrides.rootPlugin ?? { ...good, version: "1.0.0" };
  const agyPlugin = overrides.agyPlugin ?? {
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
  };
  put("plugin.json", JSON.stringify(rootPlugin, null, 2) + "\n");
  put(".claude-plugin/plugin.json", JSON.stringify({ name: "spec-dev", version: "1.0.0" }));
  put(".claude-plugin/marketplace.json", JSON.stringify({ metadata: { version: "1.0.0" }, plugins: [{ name: "spec-dev", skills: ["./skills/demo"] }] }));
  put(".codex-plugin/plugin.json", JSON.stringify({ name: "spec-dev", version: "1.0.0" }));
  put(".antigravity-plugin/plugin.json", JSON.stringify(agyPlugin, null, 2) + "\n");
  put("package.json", JSON.stringify({ name: "spec-dev", version: "1.0.0" }));
  put("skills/demo/SKILL.md", "---\nname: demo\ndescription: demo\n---\n# Demo\n");
  put("hooks.json", JSON.stringify({
    "spec-dev-session": {
      enabled: true,
      SessionStart: [{ type: "command", command: "node ./guardrail/session-context.mjs --host antigravity", timeout: 10 }],
    },
  }, null, 2) + "\n");
  put("guardrail/session-context.mjs", "// stub\n");
  if (overrides.logoContent !== null) {
    put(overrides.logoFile ?? "assets/logo.svg", overrides.logoContent ?? VALID_SVG_128);
  }
  if (overrides.extraFiles) {
    for (const [rel, body] of Object.entries(overrides.extraFiles)) {
      put(rel, body);
    }
  }
  return dir;
}

test("check-plugin.mjs --root 无条件调用 agent-plugin-1.0.0 校验根级 plugin.json", (t) => {
  for (const badPlugin of [
    { ...good, name: "Bad Name!!", version: "1.0.0" },
    { ...good, version: "1.0.0", unexpectedTopLevel: true },
  ]) {
    const dir = createCheckPluginFixture(t, { rootPlugin: badPlugin });
    const res = spawnSync(process.execPath, [path.join(repoRoot, "scripts/check-plugin.mjs"), "--root", dir], { encoding: "utf8" });
    assert.notEqual(res.status, 0, `invalid plugin.json must fail check-plugin.mjs: ${JSON.stringify(badPlugin)}`);
  }
});

test("validate 支持 anyOf 与 oneOf 组合关键字", () => {
  const authorSchema = {
    anyOf: [
      { type: "string" },
      {
        type: "object",
        additionalProperties: false,
        properties: { name: { type: "string" }, url: { type: "string" } },
      },
    ],
  };
  let errors = [];
  validate("FlameMida", authorSchema, "$.author", errors);
  assert.deepEqual(errors, []);

  errors = [];
  validate({ name: "FlameMida", url: "https://github.com/FlameMida" }, authorSchema, "$.author", errors);
  assert.deepEqual(errors, []);

  errors = [];
  validate(42, authorSchema, "$.author", errors);
  assert.ok(errors.length > 0, "anyOf must reject number");

  errors = [];
  validate({ name: "FlameMida", unknown: true }, authorSchema, "$.author", errors);
  assert.ok(errors.length > 0, "anyOf must reject object with unknown key");

  const skillsSchema = {
    oneOf: [
      { type: "string", pattern: "\\S" },
      { type: "array", items: { type: "string", pattern: "\\S" } },
    ],
  };
  errors = [];
  validate("./extra-skills", skillsSchema, "$.skills", errors);
  assert.deepEqual(errors, []);

  errors = [];
  validate(["./a", "./b"], skillsSchema, "$.skills", errors);
  assert.deepEqual(errors, []);

  for (const bad of [123, "", [""]]) {
    errors = [];
    validate(bad, skillsSchema, "$.skills", errors);
    assert.ok(errors.length > 0, `oneOf must reject ${JSON.stringify(bad)}`);
  }

  // 显式 oneOf 命中 0 分支或同时命中 2 分支时均报错
  const overlapOneOf = {
    oneOf: [
      { type: "number", minimum: 0 },
      { type: "number", maximum: 10 },
    ],
  };
  errors = [];
  validate(5, overlapOneOf, "$.x", errors);
  assert.ok(errors.length > 0, "oneOf matching 2 branches must fail");

  errors = [];
  validate("not-a-number", overlapOneOf, "$.x", errors);
  assert.ok(errors.length > 0, "oneOf matching 0 branches must fail");

  // 无参数帮助文本包含 anyOf 与 oneOf
  const usage = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(usage.status, 2);
  assert.match(usage.stdout, /\banyOf\b/);
  assert.match(usage.stdout, /\boneOf\b/);
});

test("Scenario: 六处清单版本同步、官方 Schema 与 Marketplace 附加校验", (t) => {
  // 1. 官方原始 Schema 层
  const realAgyPath = path.join(repoRoot, ".antigravity-plugin", "plugin.json");
  assert.ok(existsSync(realAgyPath), ".antigravity-plugin/plugin.json must exist");
  assert.deepEqual(validateFileAgainstSchema("antigravity-plugin-1.0.0", realAgyPath), []);

  const writeTempJson = (obj) => {
    const dir = mkdtempSync(path.join(tmpdir(), "agy-schema-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, "plugin.json");
    writeFileSync(file, JSON.stringify(obj, null, 2) + "\n");
    return file;
  };

  for (const invalid of [
    { name: "bad/name" },
    { name: "ok-name", suggestedPrompts: ["a", "b", "c", "d"] },
    { name: "ok-name", logo: "https://example.com/logo.png" },
    { name: "ok-name", logo: "assets/logo.txt" },
    { name: "ok-name", unexpectedTopLevel: true },
  ]) {
    const errs = validateFileAgainstSchema("antigravity-plugin-1.0.0", writeTempJson(invalid));
    assert.ok(errs.length > 0, `official schema must reject ${JSON.stringify(invalid)}`);
  }

  // 官方快照保持上游语义：允许 Spec_Dev 与 skills: []
  assert.deepEqual(
    validateFileAgainstSchema("antigravity-plugin-1.0.0", writeTempJson({ name: "Spec_Dev", skills: [] })),
    [],
    "official schema snapshot must preserve upstream name pattern and empty skills array allowance",
  );

  // 2. 通用 Marketplace + 本插件专属层（先跑合法基线）
  const baseDir = createCheckPluginFixture(t);
  const baseRes = spawnSync(process.execPath, [path.join(repoRoot, "scripts/check-plugin.mjs"), "--root", baseDir], { encoding: "utf8" });
  assert.equal(baseRes.status, 0, `valid baseline fixture must pass:\n${baseRes.stderr || baseRes.stdout}`);

  const baseAgy = JSON.parse(readFileSync(path.join(baseDir, ".antigravity-plugin/plugin.json"), "utf8"));
  const mutations = [
    {
      label: "name violates strict kebab-case",
      opts: { agyPlugin: { ...baseAgy, name: "Spec_Dev" } },
      pattern: /kebab-case|name/i,
    },
    {
      label: "author missing non-empty author.name",
      opts: { agyPlugin: { ...baseAgy, author: {} } },
      pattern: /author/i,
    },
    {
      label: "suggestedPrompts has 4 items",
      opts: { agyPlugin: { ...baseAgy, suggestedPrompts: ["1", "2", "3", "4"] } },
      pattern: /suggestedPrompts/i,
    },
    {
      label: "spec-dev suggestedPrompts has only 2 items",
      opts: { agyPlugin: { ...baseAgy, suggestedPrompts: ["1", "2"] } },
      pattern: /suggestedPrompts.*3|3.*suggestedPrompts/i,
    },
    {
      label: "spec-dev logo is not fixed assets/logo.svg",
      opts: {
        agyPlugin: { ...baseAgy, logo: "assets/other.svg" },
        extraFiles: { "assets/other.svg": VALID_SVG_128 },
      },
      pattern: /assets\/logo\.svg/i,
    },
    {
      label: "logo is non-.svg (.png)",
      opts: {
        agyPlugin: { ...baseAgy, name: "demo-plugin", logo: "assets/logo.png" },
        extraFiles: { "assets/logo.png": "not-an-svg" },
      },
      pattern: /\.svg|logo/i,
    },
    {
      label: "logo traverses outside plugin root",
      opts: { agyPlugin: { ...baseAgy, name: "demo-plugin", logo: "../escape.svg" } },
      pattern: /logo|escape|outside|relative/i,
    },
    {
      label: "logo points to nonexistent file",
      opts: { logoContent: null },
      pattern: /logo.*exist|missing|not found/i,
    },
    {
      label: "logo SVG is non-square (200x100)",
      opts: {
        logoContent: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100"/></svg>\n',
      },
      pattern: /1:1|square|viewBox/i,
    },
    {
      label: "logo SVG is too small (64x64)",
      opts: {
        logoContent: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64"/></svg>\n',
      },
      pattern: /128|viewBox/i,
    },
    {
      label: "logo SVG has non-numeric minX/minY in viewBox",
      opts: {
        logoContent: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="foo bar 128 128"><rect width="128" height="128"/></svg>\n',
      },
      pattern: /invalid viewBox|viewBox/i,
    },
    {
      label: "logo SVG has viewBox outside root <svg> tag",
      opts: {
        logoContent: '<svg xmlns="http://www.w3.org/2000/svg"><g viewBox="0 0 128 128"/></svg>\n',
      },
      pattern: /viewBox/i,
    },
  ];

  for (const { label, opts, pattern } of mutations) {
    const dir = createCheckPluginFixture(t, opts);
    const res = spawnSync(process.execPath, [path.join(repoRoot, "scripts/check-plugin.mjs"), "--root", dir], { encoding: "utf8" });
    assert.notEqual(res.status, 0, `${label}: check-plugin.mjs must fail`);
    assert.match(res.stderr, pattern, `${label}: expected diagnostic matching ${pattern}, got:\n${res.stderr}`);
  }
});

test("validate-output.mjs 经由软链路径作为 CLI 启动时仍正常执行 main()", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "vo-symlink-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const link = path.join(dir, "validate-output-link.mjs");
  try {
    symlinkSync(script, link);
  } catch (err) {
    if (process.platform === "win32" && err?.code === "EPERM") {
      t.skip("Windows environment lacks symlink privilege (EPERM)");
      return;
    }
    throw err;
  }
  const res = spawnSync(process.execPath, [link, "agent-plugin-1.0.0", path.join(repoRoot, "plugin.json")], { encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).ok, true);
});
