import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const repoRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const at=rel=>path.join(repoRoot,rel);
test('S26 可发现的命令入口：发布描述到同一CLI',()=>{
 assert.equal(existsSync(at('commands/status.md')),true);
 const command=readFileSync(at('commands/status.md'),'utf8');assert.match(command,/scripts\/status\.mjs/);assert.match(command,/未重新验收/);assert.match(command,/未知不等于没有/);
 const prompts=JSON.parse(readFileSync(at('.codex-plugin/plugin.json'),'utf8')).interface.defaultPrompt;
 assert.ok(prompts.some(p=>p.includes('spec-dev status')));
 for(const f of ['README.md','README.zh-CN.md']){const s=readFileSync(at(f),'utf8');assert.match(s,/scripts\/status\.mjs/);assert.match(s,/--repo/);assert.match(s,/--json/);}
});
