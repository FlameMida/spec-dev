import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, existsSync, statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const skillsDir = path.join(root, 'skills');
const raw = f => readFileSync(path.join(root, f), 'utf8');
// anysearch 是上游内嵌 skill，不纳入本仓库的措辞约定。
const skills = readdirSync(skillsDir).filter(n => n !== 'anysearch' && existsSync(path.join(skillsDir, n, 'SKILL.md')));
const HOST_COMPAT = 'skills/requirement-analysis/references/host-compat.md';
const PLUGIN_ROOT = 'skills/requirement-analysis/references/plugin-root.md';

function markdownFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (['evals', 'vendor', 'node_modules'].includes(name)) continue;
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) out.push(...markdownFiles(file));
    else if (name.endsWith('.md')) out.push(file);
  }
  return out;
}
const rel = file => path.relative(root, file).split(path.sep).join('/');
const docs = skill => markdownFiles(path.join(skillsDir, skill));

// 只看正文里的链接：围栏代码块与行内代码是示例，不是引用。
function links(text) {
  const out = [];
  let fence = null;
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*(`{3,}|~{3,})/);
    if (m) {
      if (fence === null) fence = m[1];
      else if (m[1][0] === fence[0] && m[1].length >= fence.length) fence = null;
      continue;
    }
    if (fence !== null) continue;
    for (const link of line.replace(/(`+).*?\1/g, '').matchAll(/\[[^\]]+\]\(([^)\s]+)\)/g)) {
      const url = link[1];
      if (/^[a-zA-Z]+:/.test(url) || url.startsWith('#') || url.startsWith('/')) continue;
      out.push(decodeURIComponent(url.split('#')[0]));
    }
  }
  return out;
}

test('skill 不依赖 skills/ 之外的插件文件', () => {
  for (const skill of skills) for (const file of docs(skill)) {
    const name = rel(file);
    if (name === PLUGIN_ROOT) continue;
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /CLAUDE_PLUGIN_ROOT/, name);
    assert.doesNotMatch(text, /\bagents\/[a-z-]+\.md/, name);
    assert.doesNotMatch(text, /validate-output|review-runner|execution-evidence|task-binding|scripts\/status\.mjs/, name);
    for (const target of links(text)) {
      const resolved = path.resolve(path.dirname(file), target);
      const inside = path.relative(skillsDir, resolved);
      assert.ok(!inside.startsWith('..') && !path.isAbsolute(inside), `${name} 链接到 skills/ 之外：${target}`);
      assert.ok(existsSync(resolved), `${name} 链接失效：${target}`);
    }
  }
});

test('agents 目录已删除，brief 随 skill 分发', () => {
  assert.ok(!existsSync(path.join(root, 'agents')));
  for (const brief of [
    'skills/executing-plans/references/reviewer-brief.md',
    'skills/requirement-analysis/references/explorer-brief.md',
    'skills/requirement-analysis/references/external-research-brief.md',
  ]) assert.ok(existsSync(path.join(root, brief)), brief);
});

test('宿主专有工具名只出现在 host-compat', () => {
  for (const skill of skills) for (const file of docs(skill)) {
    const name = rel(file);
    if (name === HOST_COMPAT) continue;
    assert.doesNotMatch(readFileSync(file, 'utf8'),
      /AskUserQuestion|TaskCreate|TaskUpdate|update_plan|spawn_agent|wait_agent|EnterWorktree|subagent_type|run_in_background|CODEX_CI|WebSearch|WebFetch/, name);
  }
});

test('所有非 vendored skill 入口无行首坏标签且宿主适配段逐字一致', () => {
  const canonical = raw(HOST_COMPAT).split('\n').find(line => line.startsWith('> **宿主适配**：'));
  assert.ok(canonical, 'host-compat.md 缺宿主适配段');
  for (const pattern of [/提问/, /子代理/, /进度/, /按名称加载/]) assert.match(canonical, pattern);
  assert.equal(skills.length, 12, '预期 12 个非 vendored skill');
  for (const skill of skills) {
    const text = raw(`skills/${skill}/SKILL.md`);
    assert.doesNotMatch(text, /^\/[A-Za-z]+>/m, `skills/${skill}/SKILL.md 含行首损坏标签`);
    assert.ok(text.split('\n').includes(canonical), `skills/${skill}/SKILL.md 缺统一宿主适配段`);
  }
});

test('命令、anysearch 描述、README、守卫模板与预览横幅无宿主私有残留', () => {
  const commandFiles = readdirSync(path.join(root, 'commands'))
    .filter(f => f.endsWith('.md'))
    .map(f => `commands/${f}`);
  const checked = [
    ...commandFiles,
    'skills/anysearch/SKILL.md',
    'skills/anysearch/agents/openai.yaml',
    'README.md',
    'README.zh-CN.md',
    'guardrail/templates/AGENTS.md.snippet',
    'guardrail/templates/CLAUDE.md.snippet',
  ];
  for (const file of checked) {
    const text = raw(file);
    assert.doesNotMatch(text, /rtk proxy|WebSearch|WebFetch/, `${file} 不应包含私有或宿主专有工具名`);
  }
  assert.doesNotMatch(raw('skills/visual-preview/scripts/frame-template.html'), /Claude Code \/ Codex CLI/);
});

test('计划与执行主链不用跨 skill 文件链接', () => {
  for (const skill of ['writing-plans', 'executing-plans', 'using-git-worktrees', 'test-driven-development']) {
    const own = path.join(skillsDir, skill);
    for (const file of docs(skill)) for (const target of links(readFileSync(file, 'utf8'))) {
      const inside = path.relative(own, path.resolve(path.dirname(file), target));
      assert.ok(!inside.startsWith('..'), `${rel(file)} 跨 skill 链接：${target}`);
    }
  }
});

test('外部搜索条款按 skill 名称引用 anysearch', () => {
  for (const skill of skills) {
    const text = raw(`skills/${skill}/SKILL.md`);
    if (!/外部搜索/.test(text)) continue;
    assert.match(text, /anysearch/, skill);
    assert.doesNotMatch(text, /exploration-patterns\.md|agent-dispatch\.md/, skill);
  }
});

test('skill 自己的脚本目录变量在 host-compat 有定义，用到的地方带兜底', () => {
  const compat = raw(HOST_COMPAT);
  assert.match(compat, /\$\{CLAUDE_SKILL_DIR\}/);
  assert.match(compat, /单个文件[\s\S]{0,40}相对路径[\s\S]{0,60}按名称加载/);
  for (const skill of skills) for (const file of docs(skill)) {
    const text = readFileSync(file, 'utf8');
    if (rel(file) === HOST_COMPAT || rel(file) === PLUGIN_ROOT || !text.includes('${CLAUDE_SKILL_DIR}')) continue;
    assert.match(text, /(未替换|没有替换)时/, rel(file));
  }
});

test('Antigravity 专有工具名（现行与已退役）只出现在 host-compat.md', () => {
  const agyTools = /\b(?:invoke_subagent|define_subagent|ask_question|update_steps|write_file|edit_file|read_file|replace_file_content|multi_replace_file_content|write_to_file)\b/;
  for (const skill of skills) for (const file of docs(skill)) {
    const name = rel(file);
    if (name === HOST_COMPAT) continue;
    assert.doesNotMatch(readFileSync(file, 'utf8'), agyTools, `${name} 不得泄漏 Antigravity 专有工具名`);
  }
});

test('Antigravity 多宿主文档按职责同步登记', () => {
  // 1. host-compat.md
  const compat = raw(HOST_COMPAT);
  assert.match(compat, /Antigravity/);
  for (const token of ['write_file', 'edit_file', 'read_file', 'ask_question', 'invoke_subagent', 'update_steps', '.agents/hooks.json', '~/.gemini/config/plugins/']) {
    assert.ok(compat.includes(token), `host-compat.md 缺少 ${token}`);
  }
  assert.match(compat, /update_steps[\s\S]{0,80}(降级|落盘|不可用)/);

  // 2. plugin-root.md
  const pr = raw(PLUGIN_ROOT);
  assert.match(pr, /~\/\.gemini\/config\/plugins/);
  assert.match(pr, /Windows|C:\\|UNC|\\\\/);
  assert.match(pr, /Antigravity/);
  assert.match(pr, /scripts\/doctor\.mjs/);
  assert.match(pr, /scripts\/status\.mjs/);
  assert.doesNotMatch(pr, /node\s+"~\//, 'plugin-root.md 命令不得把 ~ 包在双引号内（POSIX 不展开）');
  assert.doesNotMatch(pr, /agy plugin install.*转换/, 'plugin-root.md 不得声称原生安装自动转换 commands/ 为 skill');

  // 3. README.md 与 README.zh-CN.md
  const en = raw('README.md');
  const zh = raw('README.zh-CN.md');
  for (const [name, text] of [['README.md', en], ['README.zh-CN.md', zh]]) {
    for (const token of ['agy plugin install https://github.com/FlameMida/spec-dev/tree/dist', '.antigravity-plugin/', 'assets/logo.svg', 'hooks.json', '--agy-validate', '--require-agy']) {
      assert.ok(text.includes(token), `${name} 缺少 ${token}`);
    }
    assert.doesNotMatch(text, /node\s+"~\//, `${name} 命令不得把 ~ 包在双引号内（POSIX 不展开）`);
    assert.doesNotMatch(text, /converts `commands\/` into skills|把 `commands\/` 转为 skill/, `${name} 不得声称原生安装自动转换 commands/ 为 skill`);
    const softRows = text.split('\n').filter((l) => l.startsWith('| soft |'));
    assert.ok(softRows.some((l) => /`agy`\s*CLI/i.test(l)), `${name} 运行时依赖表 soft 行缺少 agy CLI`);
    assert.match(text, /Windows[\s\S]{0,160}(cross-platform|跨平台)/i, `${name} 须明确区分 Linux/macOS 全量 npm test 与 Windows 跨平台单测集`);
  }
  assert.match(en, /six versions/i);
  assert.doesNotMatch(en, /five versions/i);
  assert.match(en, /--require-agy/);
  assert.match(en, /skip|soft-skip/i);
  assert.match(zh, /六处版本号|六处版本/);
  assert.doesNotMatch(zh, /五处版本号|五处版本/);
  assert.match(zh, /软跳过/);
  assert.match(zh, /强制/);

  // 4. guardrail 文档与模板
  for (const file of [
    'guardrail/README.md',
    'guardrail/README.zh-CN.md',
    'guardrail/templates/AGENTS.md.snippet',
    'guardrail/templates/CLAUDE.md.snippet',
  ]) {
    const text = raw(file);
    assert.match(text, /Antigravity/, `${file} 缺少 Antigravity`);
    assert.ok(text.includes('.agents/hooks.json'), `${file} 缺少 .agents/hooks.json`);
  }
  for (const file of ['guardrail/README.md', 'guardrail/README.zh-CN.md']) {
    const text = raw(file);
    assert.ok(text.includes('run_command'), `${file} 缺少 run_command 边界说明`);
    assert.ok(text.includes('../scripts/spec-dev/'), `${file} 缺少 ../scripts/spec-dev/ 相对路径说明`);
  }

  // 5. AGENTS.md
  const agentsMd = raw('AGENTS.md');
  assert.match(agentsMd, /六处版本号/);
  assert.doesNotMatch(agentsMd, /五处版本号/);
  assert.ok(agentsMd.includes('--agy-validate'), 'AGENTS.md 缺少 --agy-validate');
  assert.ok(agentsMd.includes('--require-agy'), 'AGENTS.md 缺少 --require-agy');
});
