#!/usr/bin/env node
// openai.yaml 漂移 tripwire：openai.yaml 是 SKILL.md description 的 Codex 端手工副本，
// 无法自动校验语义一致，但可以确定性地拦住"改了 SKILL 忘了 openai.yaml"的脱节。
// 检查项：
//   1. 每个 skills/<name>/ 必须有 agents/openai.yaml，且含必需结构键
//   2. 存在 evals/trigger-evals.json 的 skill，其 description_under_test 必须与 SKILL.md frontmatter description 逐字同步（无条件检查）
//   3. 暂存改动包含某 SKILL.md 而未同时暂存其 openai.yaml 时报错
// 豁免第 3 项（确认本次 SKILL 改动不影响触发描述时）：SKIP_OPENAI_SYNC_CHECK=1
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
let targetRoot = defaultRoot;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--root") {
    if (!argv[i + 1] || argv[i + 1].startsWith("--")) {
      console.error("Missing value for --root");
      process.exit(2);
    }
    targetRoot = path.resolve(argv[++i]);
  } else {
    console.error(`Unknown option: ${argv[i]}`);
    process.exit(2);
  }
}
const skillsDir = path.join(targetRoot, "skills");

// 必需键按行首锚定匹配（含预期缩进层级），避免 retry_policy: 或注释中的同名串造成假阳性
const REQUIRED_KEYS = [
  { label: "interface", re: /^interface:/m },
  { label: "interface.display_name", re: /^\s+display_name:/m },
  { label: "interface.short_description", re: /^\s+short_description:/m },
  { label: "interface.default_prompt", re: /^\s+default_prompt:/m },
  { label: "policy", re: /^policy:/m },
  { label: "policy.allow_implicit_invocation", re: /^\s+allow_implicit_invocation:/m },
];

// 解析 SKILL.md frontmatter 中的 description：支持单行（双引号/单引号/裸值）以及 > / >- / >+ / | / |- / |+ 块标量。
function extractFrontmatterDescription(text) {
  const normalized = String(text ?? "").replace(/\r\n/g, "\n");
  if (!/^---(?:\n|$)/.test(normalized)) return null;
  const endMatch = /\n---(?:\n|$)/.exec(normalized.slice(3));
  if (!endMatch) return null;
  const lines = normalized.slice(3, 3 + endMatch.index).split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^description:\s*(.*)$/);
    if (!m) continue;
    const rest = m[1].trim();
    if (/^[>|][+-]?$/.test(rest)) {
      const style = rest[0];
      const chomp = rest[1] || "";
      const collected = [];
      let baseIndent = null;
      for (let j = i + 1; j < lines.length; j++) {
        const line = lines[j];
        if (!line.trim()) {
          collected.push("");
          continue;
        }
        const indentMatch = line.match(/^(\s+)/);
        if (!indentMatch) break;
        const indent = indentMatch[1].length;
        if (baseIndent === null) baseIndent = indent;
        if (indent < baseIndent) break;
        collected.push(line.slice(baseIndent));
      }
      while (collected.length > 0 && collected[collected.length - 1] === "" && chomp !== "+") {
        collected.pop();
      }
      if (style === "|") {
        const body = collected.join("\n");
        return chomp === "-" ? body : chomp === "+" ? `${body}\n` : body;
      }
      // Folded scalar (> / >- / >+): fold adjacent non-empty lines with a single space, preserve blank lines as paragraph breaks
      let out = "";
      let blankRun = 0;
      for (const item of collected) {
        if (item === "") {
          blankRun += 1;
        } else {
          if (out) out += blankRun > 0 ? "\n".repeat(blankRun) : " ";
          out += item;
          blankRun = 0;
        }
      }
      if (chomp === "+" && blankRun > 0) out += "\n".repeat(blankRun);
      return out;
    }
    if (rest.startsWith('"') && rest.endsWith('"') && rest.length >= 2) {
      try {
        return JSON.parse(rest);
      } catch {
        return rest.slice(1, -1);
      }
    }
    if (rest.startsWith("'") && rest.endsWith("'") && rest.length >= 2) {
      return rest.slice(1, -1).replace(/''/g, "'");
    }
    return rest;
  }
  return null;
}

const problems = [];
let skillCount = 0;

for (const entry of readdirSync(skillsDir)) {
  const skillDir = path.join(skillsDir, entry);
  if (!statSync(skillDir).isDirectory()) continue;
  const skillMdPath = path.join(skillDir, "SKILL.md");
  if (!existsSync(skillMdPath)) continue;
  skillCount += 1;

  const yamlPath = path.join(skillDir, "agents", "openai.yaml");
  if (!existsSync(yamlPath)) {
    problems.push(`skills/${entry}: missing agents/openai.yaml (Codex interface file) / 缺少 agents/openai.yaml（Codex 平台接口文件）`);
  } else {
    const content = readFileSync(yamlPath, "utf8");
    for (const key of REQUIRED_KEYS) {
      if (!key.re.test(content)) {
        problems.push(`skills/${entry}/agents/openai.yaml: missing required key ${key.label} / 缺少必需键 ${key.label}`);
      }
    }
  }

  // 无条件校验 trigger-evals.json 的 description_under_test 与 SKILL.md 同步（不受 SKIP_OPENAI_SYNC_CHECK 豁免）
  const triggerPath = path.join(skillDir, "evals", "trigger-evals.json");
  if (existsSync(triggerPath)) {
    const expectedDesc = extractFrontmatterDescription(readFileSync(skillMdPath, "utf8"));
    let triggerData;
    try {
      triggerData = JSON.parse(readFileSync(triggerPath, "utf8"));
    } catch (err) {
      problems.push(`skills/${entry}/evals/trigger-evals.json: invalid JSON (${err.message})`);
      continue;
    }
    if (typeof expectedDesc !== "string" || expectedDesc.length === 0) {
      problems.push(`skills/${entry}/SKILL.md: cannot parse frontmatter description for trigger-evals sync check`);
    } else if (triggerData?.description_under_test !== expectedDesc) {
      problems.push(
        `skills/${entry}/evals/trigger-evals.json: description_under_test is out of sync with SKILL.md frontmatter description / 与 SKILL.md frontmatter description 不一致`,
      );
    }
  }
}

if (process.env.SKIP_OPENAI_SYNC_CHECK !== "1") {
  const staged = spawnSync("git", ["diff", "--cached", "--name-only"], {
    cwd: targetRoot,
    encoding: "utf8",
  });
  if (staged.status === 0) {
    const files = new Set(
      staged.stdout
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
    );
    for (const f of files) {
      const m = f.match(/^skills\/([^/]+)\/SKILL\.md$/);
      if (m && !files.has(`skills/${m[1]}/agents/openai.yaml`)) {
        problems.push(
          `skills/${m[1]}/SKILL.md staged without its agents/openai.yaml. / 已暂存修改，但同 skill 的 agents/openai.yaml 未同步。` +
            `Check whether the Codex trigger description needs sync, or skip with SKIP_OPENAI_SYNC_CHECK=1. / 请核对 Codex 端触发描述是否需要更新；确认无需同步可用 SKIP_OPENAI_SYNC_CHECK=1 跳过`
        );
      }
    }
  }
}

if (problems.length > 0) {
  console.error("openai.yaml sync check failed: / openai.yaml 同步检查未通过：");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

console.log(`openai.yaml sync checks passed (${skillCount} skills).`);
