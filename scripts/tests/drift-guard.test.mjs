import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,rmSync,symlinkSync,unlinkSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {workflowFixture,specText} from './helpers/workflow-fixture.mjs';
const cli='guardrail/check-spec-drift.mjs',guard=(f,args,options={})=>f.run(cli,args,options);
const specBody=f=>readFileSync(path.join(f.root,f.spec),'utf8');

test('active spec blocks covered code that changes without it',t=>{
  const f=workflowFixture(t);f.put('src/app.mjs','export const value=2;\n');f.git('add','src/app.mjs');
  const r=guard(f,['--staged']);assert.equal(r.status,1);assert.match(r.stderr,/drift guard/);
});
test('实施期间 spec 保持 draft，任务提交不被拦',t=>{
  const f=workflowFixture(t,{status:'draft'}),start=f.git('rev-parse','HEAD');
  f.put('src/app.mjs','export const value=2;\n');f.git('add','src/app.mjs');
  assert.equal(guard(f,['--staged']).status,0);
  assert.equal(guard(f,['--hook'],{input:JSON.stringify({tool_input:{file_path:'src/app.mjs'}})}).status,0);
  f.commit('feat(T01): implementation');
  assert.equal(guard(f,['--range',start+'..HEAD']).status,0);
});
test('交付提交翻 active 后，后续改动重新受守卫保护',t=>{
  const f=workflowFixture(t,{status:'draft'}),start=f.git('rev-parse','HEAD');
  f.put('src/app.mjs','export const value=2;\n');f.commit('feat(T01): implementation');
  f.put(f.spec,specText('active'));f.commit('deliver: activate spec');
  assert.equal(guard(f,['--range',start+'..HEAD']).status,0,'the implementation and delivery commits pass');
  const delivered=f.git('rev-parse','HEAD');
  f.put('src/app.mjs','export const value=3;\n');f.commit('later change without spec');
  assert.equal(guard(f,['--range',delivered+'..HEAD']).status,1);
});
test('修订已 active 的 spec：先改回 draft，交付时再翻 active',t=>{
  const f=workflowFixture(t),start=f.git('rev-parse','HEAD');
  f.put(f.spec,specText('draft')+'revised behavior\n');f.commit('spec: revise and return to draft');
  f.put('src/app.mjs','export const value=2;\n');f.commit('feat(T01): implementation');
  f.put(f.spec,specText('active')+'revised behavior\n');f.commit('deliver: activate spec');
  assert.equal(guard(f,['--range',start+'..HEAD']).status,0);
});
test('被取代的旧 spec 不再拦截，后继在交付时接管',t=>{
  const f=workflowFixture(t),start=f.git('rev-parse','HEAD'),next='.spec-dev/next/spec/next-design.md';
  f.put(f.spec,specText('superseded','  superseded_by: '+next+'\n'));f.put(next,specText('draft'));f.commit('start: supersede the old spec');
  f.put('src/app.mjs','export const value=2;\n');f.commit('feat(T01): implementation');
  f.put(next,specText('active'));f.commit('deliver: activate successor');
  assert.equal(guard(f,['--range',start+'..HEAD']).status,0);
  const delivered=f.git('rev-parse','HEAD');f.put('src/app.mjs','export const value=3;\n');f.commit('later change');
  const r=guard(f,['--range',delivered+'..HEAD']);assert.equal(r.status,1);assert.match(r.stderr,/next-design\.md/);
});
test('没有 frontmatter 的一页 spec 不参与守卫',t=>{
  const f=workflowFixture(t);f.put(f.spec,'# fixture\n\n## 目标与成功标准\n');f.commit('plain one-page spec');
  f.put('src/app.mjs','export const value=2;\n');f.git('add','src/app.mjs');assert.equal(guard(f,['--staged']).status,0);
});
test('历史上带 Spec-Task 的提交告警放行，不再核验绑定',t=>{
  const f=workflowFixture(t),start=f.git('rev-parse','HEAD');
  f.put('src/app.mjs','export const value=2;\n');
  const tip=f.commit('implementation\n\nSpec-Task: '+JSON.stringify({plan:f.feature+'/plan/index.md',task:'T01',authority:start}));
  const range=guard(f,['--range',start+'..'+tip]);assert.equal(range.status,0,range.stderr);assert.match(range.stderr,/Spec-Task/);
  const push=guard(f,['--push'],{input:`refs/heads/new ${tip} refs/heads/new ${'0'.repeat(40)}\n`});assert.equal(push.status,0,push.stderr);
});
test('staged check reads the index, never unstaged spec content',t=>{
  const f=workflowFixture(t);f.put('src/app.mjs','export const value=2;\n');f.git('add','src/app.mjs');
  f.put(f.spec,specBody(f)+'synchronized\n');
  assert.equal(guard(f,['--staged']).status,1,'an unstaged spec edit does not count for a commit');
  f.git('add',f.spec);assert.equal(guard(f,['--staged']).status,0);
});
test('edit hook accepts a spec already changed in the working tree',t=>{
  const f=workflowFixture(t),input=JSON.stringify({tool_input:{file_path:path.join(f.root,'src/app.mjs')}});
  assert.equal(guard(f,['--hook'],{input}).status,2);
  f.put(f.spec,specBody(f)+'synchronized\n');assert.equal(guard(f,['--hook'],{input}).status,0);
  assert.equal(guard(f,['--hook'],{input:JSON.stringify({tool_input:{file_path:path.join(f.outer,'outside.mjs')}})}).status,0,'paths outside the repository are ignored');
});
test('worktree audit is strict, and only advisory with --warn-only',t=>{
  const f=workflowFixture(t);f.put('src/app.mjs','export const value=2;\n');
  assert.equal(guard(f,['--worktree']).status,2);
  const advisory=guard(f,['--worktree','--warn-only']);
  assert.equal(advisory.status,0,advisory.stderr);assert.match(JSON.parse(advisory.stdout).systemMessage,/drift guard/);
});
test('history is checked commit by commit, so a later revert does not hide drift',t=>{
  const f=workflowFixture(t),start=f.git('rev-parse','HEAD');
  f.put('src/out.mjs','export const out=1;\n');f.commit('add');f.git('rm','-q','src/out.mjs');f.commit('revert');
  assert.equal(guard(f,['--range',start+'..HEAD']).status,1);
});
test('ordinary Spec trailer cannot authorize an unsynchronized commit',t=>{
  const f=workflowFixture(t),start=f.git('rev-parse','HEAD');f.put('src/app.mjs','changed');f.commit('edit\n\nSpec: '+f.spec);
  assert.equal(guard(f,['--range',start+'..HEAD']).status,1);
});
test('refs cannot borrow synchronization from one another',t=>{
  const f=workflowFixture(t),base=f.git('rev-parse','HEAD');
  f.put(f.spec,specBody(f)+'doc change\n');const doc=f.commit();
  f.git('checkout','-qb','code',base);f.put('src/app.mjs','changed');const code=f.commit();
  const input=`refs/heads/doc ${doc} refs/heads/doc ${base}\nrefs/heads/code ${code} refs/heads/code ${base}\n`;
  assert.equal(guard(f,['--push'],{input}).status,1);
});
test('synchronized edit and both waiver forms keep their meaning',t=>{
  const f=workflowFixture(t),start=f.git('rev-parse','HEAD');f.put('src/app.mjs','changed');f.put(f.spec,specBody(f)+'synchronized\n');
  f.commit('sync');assert.equal(guard(f,['--range',start+'..HEAD']).status,0);
  const next=f.git('rev-parse','HEAD');f.put('src/app.mjs','changed again');f.commit('waiver\n\nSpec-Guard: off formatting only');assert.equal(guard(f,['--range',next+'..HEAD']).status,0);
  f.put('src/app.mjs','third change');f.git('add','src/app.mjs');
  assert.equal(guard(f,['--staged']).status,1);
  assert.equal(guard(f,['--staged'],{env:{...process.env,SPEC_DEV_GUARD:'off'}}).status,0);
});
test('merge differences are checked against every parent',t=>{
  const f=workflowFixture(t),start=f.git('rev-parse','HEAD'),branch=f.git('branch','--show-current');
  f.git('checkout','-qb','side');f.put('src/other.mjs','side change');f.commit('side without spec');
  f.git('checkout','-q',branch);f.put('README.md','unrelated');f.commit('unrelated');
  f.git('merge','-q','--no-ff','side','-m','merge');
  assert.equal(guard(f,['--range',start+'..HEAD']).status,1);
});
test('a failed commit walk fails closed; a guard-internal read error warns and passes',t=>{
  const f=workflowFixture(t),start=f.git('rev-parse','HEAD');f.put('README.md','unrelated');const tip=f.commit('unrelated');
  assert.equal(guard(f,['--range',start+'..'+tip]).status,0);
  assert.equal(guard(f,['--range','0123456789abcdef0123456789abcdef01234567..'+tip]).status,1,'unknown commit');
  assert.equal(guard(f,['--range',start+'...'+tip]).status,1,'only A..B ranges are accepted');
  const blob=f.git('rev-parse',tip+':'+f.spec),file=path.resolve(f.root,f.git('rev-parse','--git-path','objects/'+blob.slice(0,2)+'/'+blob.slice(2))),bytes=readFileSync(file);unlinkSync(file);
  const broken=guard(f,['--range',start+'..'+tip]);assert.equal(broken.status,0);assert.match(broken.stderr,/已放行/);
  writeFileSync(file,bytes);assert.equal(guard(f,['--range',start+'..'+tip]).status,0);
});

test('PreToolUse ignores read-only tool_name while blocking write tools, patches, and nameless legacy inputs',t=>{
  const f=workflowFixture(t);
  for(const payload of [
    {tool_name:'Read',tool_input:{path:'src/app.mjs'}},
    {tool_name:'mcp__codegraph__explore',tool_input:{path:'src/app.mjs'}},
    {tool_name:'Bash',tool_input:{command:"rg '*** Update File: src/app.mjs'"}},
  ]){
    const r=guard(f,['--hook'],{input:JSON.stringify(payload)});
    assert.equal(r.status,0,`read-only tool should pass: ${JSON.stringify(payload)}\n${r.stderr}`);
  }
  for(const payload of [
    {tool_name:'Edit',tool_input:{file_path:'src/app.mjs'}},
    {tool_name:'Write',tool_input:{file_path:'src/app.mjs'}},
    {tool_name:'MultiEdit',tool_input:{file_path:'src/app.mjs'}},
    {tool_name:'NotebookEdit',tool_input:{notebook_path:'src/app.mjs'}},
    {tool_name:'apply_patch',tool_input:{command:'*** Begin Patch\n*** Update File: src/app.mjs\n@@\n-1\n+2\n*** End Patch'}},
    {tool_name:'Bash',tool_input:{command:'apply_patch <<EOF\n*** Begin Patch\n*** Update File: src/app.mjs\n@@\n-1\n+2\n*** End Patch\nEOF'}},
    {tool_input:{file_path:'src/app.mjs'}},
    {tool_name:'',tool_input:{file_path:'src/app.mjs'}},
  ]){
    const r=guard(f,['--hook'],{input:JSON.stringify(payload)});
    assert.equal(r.status,2,`write/patch/legacy payload should block: ${JSON.stringify(payload)}\n${r.stderr}`);
  }
});

test('CRLF active spec still guards covered files',t=>{
  const f=workflowFixture(t);
  f.git('config','core.autocrlf','false');
  f.put(f.spec,(specText('active')+'crlf body\n').replace(/\r?\n/g,'\r\n'));
  const start=f.commit('crlf spec');
  f.put('src/app.mjs','export const value=2;\n');
  assert.equal(guard(f,['--hook'],{input:JSON.stringify({tool_name:'Edit',tool_input:{file_path:'src/app.mjs'}})}).status,2);
  f.git('add','src/app.mjs');
  assert.equal(guard(f,['--staged']).status,1);
  f.commit('drift under crlf spec');
  assert.equal(guard(f,['--range',start+'..HEAD']).status,1);
});

test('non-regular entries (dangling symlink, gitlink, ENOTDIR) do not bypass active specs',t=>{
  const f=workflowFixture(t);
  // 1) Dangling symlink under .specs/ in worktree, index, and commit
  mkdirSync(path.join(f.root,'.specs'),{recursive:true});
  symlinkSync('/nonexistent/spec-target.md',path.join(f.root,'.specs/broken-design.md'));
  f.put('src/app.mjs','export const value=2;\n');
  assert.equal(guard(f,['--hook'],{input:JSON.stringify({tool_name:'Edit',tool_input:{file_path:'src/app.mjs'}})}).status,2,'dangling symlink in worktree must not bypass active spec');
  assert.equal(guard(f,['--worktree']).status,2);
  f.git('add','.specs/broken-design.md','src/app.mjs');
  assert.equal(guard(f,['--staged']).status,1,'dangling symlink in index must not bypass active spec');
  const beforeCommit=f.git('rev-parse','HEAD');
  f.commit('drift with dangling symlink');
  assert.equal(guard(f,['--range',beforeCommit+'..HEAD']).status,1,'dangling symlink in commit must not bypass active spec');

  // 2) Gitlink (160000) under .specs/ in index and commit
  const headSha=f.git('rev-parse','HEAD');
  f.git('update-index','--add','--cacheinfo',`160000,${headSha},.specs/sub-design.md`);
  f.put('src/app.mjs','export const value=3;\n');
  f.git('add','src/app.mjs');
  assert.equal(guard(f,['--staged']).status,1,'gitlink in index must not bypass active spec');
  const beforeGitlinkCommit=f.git('rev-parse','HEAD');
  f.commit('drift with gitlink');
  assert.equal(guard(f,['--range',beforeGitlinkCommit+'..HEAD']).status,1,'gitlink in commit must not bypass active spec');

  // 3) ENOTDIR in worktree when tracked directory becomes a regular file
  f.put('.specs/dir/note.md','# note\n');
  f.commit('add dir note');
  rmSync(path.join(f.root,'.specs/dir'),{recursive:true,force:true});
  writeFileSync(path.join(f.root,'.specs/dir'),'now a file\n');
  f.put('src/app.mjs','export const value=4;\n');
  assert.equal(guard(f,['--hook'],{input:JSON.stringify({tool_name:'Edit',tool_input:{file_path:'src/app.mjs'}})}).status,2,'ENOTDIR in worktree must not bypass active spec');
  assert.equal(guard(f,['--worktree']).status,2);
});

test('H1/L1 read-only PreToolUse short-circuits during merge conflicts and Stop warn-only honors event.cwd',t=>{
  const f=workflowFixture(t);
  // Create a genuine merge conflict (unmerged index entries)
  const mainBranch=f.git('branch','--show-current');
  f.git('checkout','-qb','conflict-side');
  f.put('conflict.txt','side\n');
  f.commit('side change');
  f.git('checkout','-q',mainBranch);
  f.put('conflict.txt','main\n');
  f.commit('main change');
  try{f.git('merge','conflict-side');}catch{/* expected merge conflict */}
  assert.ok(f.git('ls-files','--unmerged').length>0,'fixture must have unmerged index entries');

  // Read-only PreToolUse must exit 0 even with unmerged index entries
  for(const payload of [
    {tool_name:'Read',tool_input:{file_path:'src/app.mjs'}},
    {tool_name:'Grep',tool_input:{path:'src/app.mjs'}},
    {tool_name:'Bash',tool_input:{command:'git status'}},
  ]){
    const r=guard(f,['--hook'],{input:JSON.stringify(payload)});
    assert.equal(r.status,0,`read-only tool blocked during merge conflict: ${JSON.stringify(payload)}\n${r.stderr}`);
  }
  // Write tool touching covered file still fails closed during merge conflict
  const writeDuringConflict=guard(f,['--hook'],{input:JSON.stringify({tool_name:'Edit',tool_input:{file_path:'src/app.mjs'}})});
  assert.equal(writeDuringConflict.status,2,'write tool should still block during unmerged state');

  // Abort merge and verify L1: symlinked subdir baseCwd + Stop --worktree --warn-only event.cwd
  f.git('merge','--abort');
  const sub=path.join(f.root,'packages/sub');
  mkdirSync(sub,{recursive:true});
  const linkedSub=path.join(f.outer,'linked-sub');
  symlinkSync(sub,linkedSub);
  const viaLinkedSub=guard(f,['--hook'],{
    cwd:f.outer,
    input:JSON.stringify({cwd:linkedSub,tool_name:'Edit',tool_input:{file_path:'../../src/app.mjs'}}),
  });
  assert.equal(viaLinkedSub.status,2,`symlinked subdir baseCwd must resolve ../../src/app.mjs inside repo: ${viaLinkedSub.stderr}`);

  f.put('src/app.mjs','export const value=99;\n');
  const stopWarn=guard(f,['--worktree','--warn-only'],{
    cwd:f.outer,
    input:JSON.stringify({hook_event_name:'Stop',cwd:f.root}),
  });
  assert.equal(stopWarn.status,0,stopWarn.stderr);
  assert.match(JSON.parse(stopWarn.stdout).systemMessage,/src\/app\.mjs/);
});
