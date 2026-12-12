import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const cli = fileURLToPath(new URL('../../skills/acceptance-qa/scripts/detect-env.mjs', import.meta.url));

test('Go root plus web frontend exposes the actual frontend test root', t => {
  const root = mkdtempSync(path.join(tmpdir(), 'acceptance-env-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  writeFileSync(path.join(root, 'go.mod'), 'module example.test/project\n');
  mkdirSync(path.join(root, 'web'));
  writeFileSync(path.join(root, 'web/package.json'), JSON.stringify({devDependencies: {'@playwright/test': '1.0'}}));
  writeFileSync(path.join(root, 'web/playwright.config.ts'), 'export default {};');
  writeFileSync(path.join(root, 'web/pnpm-lock.yaml'), 'lockfileVersion: 9');
  const result = spawnSync(process.execPath, [cli, '--cwd', root], {encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.ok(data.stacks.includes('go'));
  assert.ok(data.stacks.includes('node'));
  assert.equal(data.projects.find(p => p.project_root === path.join(root, 'web')).playwright_config, 'playwright.config.ts');
  assert.equal(data.projects.find(p => p.project_root === root).e2e_framework, null);
});

test('detect-env 去除旧 MCP 注释且所有安装/建目录建议均附“经用户同意后”前提', t => {
  const src = readFileSync(cli, 'utf8');
  assert.doesNotMatch(src, /MCP 连接状态无法从脚本探测/);

  // 夹具 1：缺 Playwright、缺 @axe-core/playwright、无测试目录
  const bare = mkdtempSync(path.join(tmpdir(), 'acceptance-env-bare-'));
  t.after(() => rmSync(bare, {recursive: true, force: true}));
  writeFileSync(path.join(bare, 'package.json'), JSON.stringify({name: 'bare'}));
  const r1 = spawnSync(process.execPath, [cli, '--cwd', bare], {encoding: 'utf8'});
  assert.equal(r1.status, 0, r1.stderr);
  const d1 = JSON.parse(r1.stdout);
  const s1 = d1.suggestions;
  assert.ok(s1.some(s => s.includes('@playwright/test') && s.includes('经用户同意后')), `缺 Playwright 建议应含经用户同意后: ${s1.join(' | ')}`);
  assert.ok(s1.some(s => s.includes('@axe-core/playwright') && s.includes('经用户同意后')), `缺 a11y 建议应含经用户同意后: ${s1.join(' | ')}`);
  assert.ok(s1.some(s => s.includes('未发现测试目录') && s.includes('经用户同意后')), `无测试目录建议应含经用户同意后: ${s1.join(' | ')}`);

  // 夹具 2：已声明 @playwright/test 但未安装（无 node_modules）
  const declared = mkdtempSync(path.join(tmpdir(), 'acceptance-env-declared-'));
  t.after(() => rmSync(declared, {recursive: true, force: true}));
  writeFileSync(path.join(declared, 'package.json'), JSON.stringify({devDependencies: {'@playwright/test': '1.0.0'}}));
  writeFileSync(path.join(declared, 'playwright.config.ts'), 'export default {};');
  const r2 = spawnSync(process.execPath, [cli, '--cwd', declared], {encoding: 'utf8'});
  assert.equal(r2.status, 0, r2.stderr);
  const s2 = JSON.parse(r2.stdout).suggestions;
  assert.ok(s2.some(s => s.includes('已声明 @playwright/test 但未安装') && s.includes('经用户同意后')), `已声明未安装建议应含经用户同意后: ${s2.join(' | ')}`);
});
