#!/usr/bin/env node
// Shared drift guard for worktree, index and per-commit history.
// A change that touches code covered by an active spec must also touch that spec.
import {execFileSync} from 'node:child_process';
import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import path from 'node:path';
import {parseFrontmatter,globMatch,isWithinWorkspace} from './lib/spec-data.mjs';
import {createGitView,GuardFailure} from './lib/git-view.mjs';
const nativeRealpath=typeof realpathSync.native==='function'?realpathSync.native:realpathSync;
const MODE=process.argv[2],TRAILER_RE=/^spec-guard:\s*(off|skip)\b/im,LEGACY_TASK_RE=/^spec-task:/im;
const warnOnly=MODE==='--worktree'&&process.argv.includes('--warn-only'),notices=[];
let host='default';
const hostIdx=process.argv.indexOf('--host');
if(hostIdx!==-1){
  const val=process.argv[hostIdx+1];
  if(MODE!=='--hook'||!val||val.startsWith('--')||!['default','antigravity'].includes(val))usage();
  host=val;
}
const IS_AGY=MODE==='--hook'&&host==='antigravity';
const stripAnsi=s=>s.replace(/\x1b\[[0-9;]*m/g,'');
let stdinCache=null;
const raw=(repo,...args)=>execFileSync('git',['-C',repo,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
const git=(repo,...args)=>raw(repo,...args).trim();
const files=(repo,...args)=>raw(repo,...args).split('\0').filter(Boolean);
function history(repo,...args){
  try{return raw(repo,...args);}catch(error){
    // A failed walk has not established that the unread commits are in sync.
    throw new GuardFailure('cannot read required Git history: '+error.message);
  }
}
const blockedCode=()=>['--hook','--worktree'].includes(MODE)?2:1;
function readStdin(){if(stdinCache===null)stdinCache=process.stdin.isTTY?'':readFileSync(0,'utf8');return stdinCache;}
function changedBetween(repo,before,after){
  if(!before)return files(repo,'diff-tree','--root','--no-commit-id','--name-only','--no-renames','-r','-z',after);
  return files(repo,'diff','--name-only','--no-renames','-z',before,after);
}
function dirty(repo){return [...new Set([...files(repo,'diff','HEAD','--name-only','--no-renames','-z'),...files(repo,'ls-files','--others','--exclude-standard','-z')])];}
function activeSpecs(view){
  const out=[];
  for(const [file,info] of view.entries()){
    if(!['100644','100755'].includes(info?.mode))continue;
    if(!/^(?:\.spec-dev\/|docs\/).*\-design\.md$|^\.specs\/.*\.md$/.test(file))continue;
    const meta=parseFrontmatter(view.readText(file)??'')?.spec_dev;if(!meta)continue;
    if(meta.status&&!['active','draft','superseded'].includes(meta.status))warn('spec '+file+': unknown status; spec is NOT guarded');
    // Only active specs guard their covers. A spec stays draft while its own
    // plan is being implemented and turns active in the delivery commit.
    if(meta.status!=='active')continue;
    const covers=Array.isArray(meta.covers)?meta.covers.filter(c=>typeof c==='string'&&c.trim()):[];
    if(!covers.length&&meta.coversSuspect)warn('spec '+file+': covers list could not be parsed; spec is NOT guarded');
    out.push({relPath:file,feature:meta.feature||file,covers,matches:f=>covers.some(g=>globMatch(g,f))});
  }return out;
}
function check(changed,view,previous,sync=[]){
  if(process.env.SPEC_DEV_GUARD==='off'){warn('SPEC_DEV_GUARD=off — check waived');return [];}
  const touched=new Set([...changed,...sync]),violations=[];
  // Old owners also guard deletions and covers changes in the candidate view.
  for(const spec of [...activeSpecs(view),...(previous?activeSpecs(previous):[])]){
    const hit=changed.filter(file=>file!==spec.relPath&&spec.matches(file));
    if(hit.length&&!touched.has(spec.relPath)&&!violations.some(v=>v.spec===spec.relPath&&JSON.stringify(v.code)===JSON.stringify(hit)))violations.push({spec:spec.relPath,feature:spec.feature,code:hit});
  }return violations;
}
function commitChecks(repo,commit,ref,body){
  if(TRAILER_RE.test(body)){warn('Spec-Guard: off — commit waived '+commit);return [];}
  // Task binding was removed. Commits it stamped were verified when they were
  // made, so history that still carries the trailer passes with a notice.
  if(LEGACY_TASK_RE.test(body)){warn('Spec-Task trailer — historical task-bound commit waived '+commit);return [];}
  const view=createGitView(repo,'commit',commit),parents=history(repo,'rev-list','--parents','-n','1',commit).trim().split(' ').slice(1),result=[];
  for(const parent of parents.length?parents:[null]){
    const violations=check(changedBetween(repo,parent,commit),view,parent?createGitView(repo,'commit',parent):null);
    if(violations.length)result.push({commit,ref,violations});
  }return result;
}
function historyChecks(repo,batches){
  return batches.flatMap(({commits,ref})=>commits.flatMap(commit=>commitChecks(repo,commit,ref,history(repo,'show','-s','--format=%B',commit))));
}
function rangeChecks(repo,range,ref=range){
  if(!range||!range.includes('..')||range.includes('...'))throw new GuardFailure('expected A..B range');
  const commits=history(repo,'rev-list','--reverse',range).trim().split('\n').filter(Boolean);
  return historyChecks(repo,[{commits,ref}]);
}
function pushChecks(repo){
  const batches=[];
  for(const line of readStdin().split('\n').filter(l=>l.trim())){
    const [localRef,localSha,remoteRef,remoteSha]=line.trim().split(/\s+/);if(!localSha||/^0+$/.test(localSha))continue;
    if(!/^[a-f0-9]{40,64}$/.test(localSha)||!/^[a-f0-9]{40,64}$/.test(remoteSha??''))throw new GuardFailure('invalid push input');
    // A new ref has no trustworthy remote boundary. Check all reachable commits.
    const range=/^0+$/.test(remoteSha)?localSha:remoteSha+'..'+localSha;
    batches.push({commits:history(repo,'rev-list','--reverse',range).trim().split('\n').filter(Boolean),ref:remoteRef||localRef});
  }
  return historyChecks(repo,batches);
}
function canonicalPath(p){
  const resolved=path.resolve(p);
  let cur=resolved;
  const tail=[];
  while(true){
    try{
      const real=nativeRealpath(cur);
      return tail.length?path.join(real,...tail):real;
    }catch{
      const parent=path.dirname(cur);
      if(parent===cur)return resolved;
      tail.unshift(path.basename(cur));
      cur=parent;
    }
  }
}
// Only paths inside the repository take part; anything else is ignored.
function repoRelative(repo,file,baseCwd=process.cwd()){
  const resolvedBase=canonicalPath(baseCwd);
  const relative=path.relative(repo,canonicalPath(path.resolve(resolvedBase,file))).split(path.sep).join('/');
  if(!relative||relative==='..'||relative.startsWith('../')||path.isAbsolute(relative)||relative.split('/')[0]==='.git')return null;
  return relative.normalize('NFC');
}
function extractEventCwd(raw){
  if(!raw||!raw.trim())return null;
  try{
    const json=JSON.parse(raw);
    return typeof json?.cwd==='string'&&json.cwd.trim()?json.cwd:null;
  }catch{
    return null;
  }
}
function nearestExistingDir(p){
  let cur=path.resolve(p);
  while(true){
    try{
      const st=lstatSync(cur);
      if(st.isDirectory())return nativeRealpath(cur);
      const parent=path.dirname(cur);
      if(parent===cur)return null;
      cur=parent;
    }catch{
      const parent=path.dirname(cur);
      if(parent===cur)return null;
      cur=parent;
    }
  }
}
function resolveGitRoot(p){
  const dir=nearestExistingDir(p);
  if(!dir)return null;
  try{
    return nativeRealpath(git(dir,'rev-parse','--show-toplevel'));
  }catch{
    return null;
  }
}
function agyDecision(decision,reason){
  const payload=reason!==undefined?{decision,reason}:{decision};
  console.log(JSON.stringify(payload));
}
try{
  if(!['--staged','--range','--push','--files','--hook','--worktree'].includes(MODE))usage();
  if(process.argv.includes('--warn-only')&&!warnOnly)usage();
  if(IS_AGY){
    const hookPayload=extractHookPayload(readStdin(),true);
    if(hookPayload.files.length===0){
      agyDecision('allow');
      process.exit(0);
    }
    let candidateWorkspaces=[];
    if(hookPayload.workspacePaths.length>0){
      candidateWorkspaces=[...new Set(hookPayload.workspacePaths.map(w=>canonicalPath(w)))];
    }else if(hookPayload.cwd){
      const cwdCanon=canonicalPath(hookPayload.cwd);
      const cwdRepo=resolveGitRoot(cwdCanon);
      candidateWorkspaces=[cwdRepo||cwdCanon];
    }else{
      agyDecision('allow');
      process.exit(0);
    }
    const relBase=hookPayload.cwd||hookPayload.workspacePaths[0]||null;
    const repoGroups=new Map();
    for(const rawFile of hookPayload.files){
      let resolvedFile;
      if(path.isAbsolute(rawFile)){
        resolvedFile=canonicalPath(rawFile);
      }else{
        if(!relBase)continue;
        resolvedFile=canonicalPath(path.resolve(canonicalPath(relBase),rawFile));
      }
      const matchedWs=candidateWorkspaces
        .filter(ws=>isWithinWorkspace(ws,resolvedFile))
        .sort((a,b)=>b.length-a.length)[0];
      if(!matchedWs)continue;
      const repo=resolveGitRoot(resolvedFile)||resolveGitRoot(matchedWs);
      if(!repo)continue;
      const rel=repoRelative(repo,resolvedFile,repo);
      if(!rel)continue;
      if(!repoGroups.has(repo))repoGroups.set(repo,new Set());
      repoGroups.get(repo).add(rel);
    }
    if(repoGroups.size===0){
      agyDecision('allow');
      process.exit(0);
    }
    const violations=[];
    for(const [repo,relFiles] of repoGroups.entries()){
      const view=createGitView(repo,'worktree'),previous=createGitView(repo,'commit','HEAD');
      violations.push(...check([...relFiles],view,previous,dirty(repo)));
    }
    if(violations.length){
      agyDecision('deny',stripAnsi(formatReport(violations)).trimEnd());
    }else{
      agyDecision('allow');
    }
    process.exitCode=0;
  }else{
    const hookPayload=MODE==='--hook'?extractHookPayload(readStdin(),false):null;
    if(MODE==='--hook'&&hookPayload.files.length===0)process.exit(0);
    const eventCwd=MODE==='--hook'?hookPayload.cwd:warnOnly?extractEventCwd(readStdin()):null;
    const baseCwd=eventCwd||process.cwd();
    const repo=nativeRealpath(git(baseCwd,'rev-parse','--show-toplevel'));let violations=[];
    if(MODE==='--range'||MODE==='--push'){
      const records=MODE==='--range'?rangeChecks(repo,process.argv[3]):pushChecks(repo);
      for(const record of records){process.stderr.write(JSON.stringify(record)+'\n');violations.push(...record.violations);}
    }else{
      let changed;
      if(MODE==='--staged')changed=files(repo,'diff','--cached','--name-only','--no-renames','-z');
      else if(MODE==='--worktree')changed=dirty(repo);
      else{
        const input=MODE==='--hook'?hookPayload.files:process.argv.slice(3);
        changed=input.map(file=>repoRelative(repo,file,baseCwd)).filter(Boolean);
        if(MODE==='--hook'&&changed.length===0)process.exit(0);
      }
      const view=createGitView(repo,MODE==='--staged'?'index':'worktree'),previous=createGitView(repo,'commit','HEAD');
      violations=check(changed,view,previous,MODE==='--hook'?dirty(repo):[]);
    }
    if(violations.length){
      report(violations);process.exitCode=blockedCode();
    }
  }
}catch(error){
  if(IS_AGY){
    if(error instanceof GuardFailure){
      agyDecision('deny',`[spec-dev guard] ${error.message} — resolve merge conflicts / git index issues before editing. / 请先解决合并冲突或 Git 索引异常后再编辑。`);
      process.exitCode=0;
    }else{
      process.stderr.write(`[spec-dev guard] 漂移守卫执行异常，已放行（请检查守卫脚本）：${error.message}\n`);
      agyDecision('allow');
      process.exitCode=0;
    }
  }else if(error instanceof GuardFailure){output('[spec-dev guard] '+error.message+'\n');process.exitCode=blockedCode();}
  else warn('漂移守卫执行异常，已放行（请检查守卫脚本）：'+error.message);
}
if(warnOnly){
  process.exitCode=0;
  if(notices.length)console.log(JSON.stringify({systemMessage:'spec-dev Stop audit (advisory / 仅提醒):\n'+notices.join('\n')}));
}
function extractHookPayload(raw, isAgy = false) {
  if (!raw.trim()) return { cwd: null, workspacePaths: [], files: [] };
  let json;
  try {
    json = JSON.parse(raw);
  } catch {
    return { cwd: null, workspacePaths: [], files: [] };
  }
  const cwd = typeof json?.cwd === "string" && json.cwd.trim() ? json.cwd.trim() : null;
  const workspacePaths = Array.isArray(json?.workspacePaths)
    ? json.workspacePaths.filter((p) => typeof p === "string" && p.trim()).map((p) => p.trim())
    : [];
  const out = new Set();

  if (isAgy) {
    const toolCall = json?.toolCall && typeof json.toolCall === "object" ? json.toolCall : null;
    const toolName =
      typeof toolCall?.name === "string"
        ? toolCall.name.trim()
        : typeof json?.tool_name === "string"
          ? json.tool_name.trim()
          : "";
    const toolArgs = toolCall?.args ?? json?.tool_input ?? null;
    const walkKeys = (node, keys) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) return node.forEach((item) => walkKeys(item, keys));
      for (const [k, v] of Object.entries(node)) {
        if (keys.includes(k) && typeof v === "string" && v.trim()) out.add(v.trim());
        else walkKeys(v, keys);
      }
    };
    if (toolName === "write_file" || toolName === "edit_file") {
      // 现行官方写工具主契约：Path 为主字段
      walkKeys(toolArgs, ["Path"]);
    } else if (/^(?:write_to_file|replace_file_content|multi_replace_file_content)$/.test(toolName)) {
      // 退役旧工具兼容分支
      walkKeys(toolArgs, ["Path", "TargetFile", "file_path", "filePath", "path", "target_file"]);
    }
    return { cwd, workspacePaths, files: [...out] };
  }

  // Codex exposes apply_patch (and shell patch commands) in tool_input.command.
  // Only scan patch directives when an explicit Begin Patch header is present.
  const cmd = json?.tool_input?.command;
  if (typeof cmd === "string" && /^\*\*\* Begin Patch\b/m.test(cmd)) {
    let inPatch = false;
    for (const line of cmd.split(/\r?\n/)) {
      if (/^\*\*\* Begin Patch\b/.test(line)) {
        inPatch = true;
        continue;
      }
      if (/^\*\*\* End Patch\b/.test(line)) {
        inPatch = false;
        continue;
      }
      if (!inPatch) continue;
      const match = line.match(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/);
      if (match) out.add(match[1]);
    }
  }
  const KEYS = ["file_path", "filePath", "path", "notebook_path", "target_file"];
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(walk);
    for (const [k, v] of Object.entries(node)) {
      if (KEYS.includes(k) && typeof v === "string") out.add(v);
      else walk(v);
    }
  };
  const toolName = typeof json?.tool_name === "string" ? json.tool_name.trim() : "";
  if (toolName) {
    if (/^(?:Edit|Write|MultiEdit|NotebookEdit)$/.test(toolName)) {
      walk(json.tool_input);
    }
  } else {
    walk(json?.tool_input ?? json);
  }
  return { cwd, workspacePaths, files: [...out] };
}


function formatReport(violations) {
  const R = (s) => `\x1b[31m${s}\x1b[0m`;
  const B = (s) => `\x1b[1m${s}\x1b[0m`;
  const lines = [];
  lines.push(R(B("✗ spec-dev drift guard: code covered by an active spec changed without syncing the spec. / spec-dev 漂移守卫：改动了 active spec 覆盖的代码，但对应 spec 未同步。")));
  lines.push("");
  for (const v of violations) {
    lines.push(`  ${B("Feature / 特性")} ${v.feature}  —  spec: ${v.spec}`);
    for (const f of v.code) lines.push(`    · ${f}`);
    lines.push("");
  }
  lines.push(B("How to resolve / 如何解除："));
  lines.push(`  1) Update the owning spec's behavior requirements and include it in this change. / 同步更新对应 spec 的行为规范，并把它一并纳入本次变更；`);
  lines.push(
    `  2) If this change truly does not affect the spec's behavior contract, leave a ${B("Spec-Guard: off <reason>")} trailer in the commit message (range checks pass it), or set ${B("SPEC_DEV_GUARD=off")} temporarily. / 若本次改动确不影响该 spec 的行为契约，在提交信息留该 trailer（区间检查会放行），或临时设该环境变量；`,
  );
  lines.push(`  3) While a plan is implementing or revising this spec, keep the spec ${B("status: draft")} on the feature branch and turn it active in the delivery commit. / 正在按计划实施或修订该 spec 时，在特性分支上让它保持 draft，交付提交里再翻 active；`);
  lines.push(`  4) If the spec is obsolete, set its frontmatter ${B("status")} to superseded AND fill ${B("superseded_by")} with the successor spec path (repo-root-relative; write a lightweight REMOVED-only successor spec if the feature is simply deleted). / 该 spec 已作废时，把其 frontmatter 的 status 改为 superseded 并同时填写 superseded_by 指向后继 spec（仓库根相对路径；特性纯删除时先写一份仅含 REMOVED 的轻量后继 spec）。`);
  lines.push("");
  lines.push(`  This applies without the spec-dev plugin too: artifacts live in .spec-dev/<date-feature>/; changing code means syncing the sibling spec. / 未安装 spec-dev 插件也应遵守：产物在 .spec-dev/<日期-特性>/，改代码即需同步同目录 spec。`);
  return lines.join("\n") + "\n";
}

function report(violations) {
  output(formatReport(violations));
}

function usage() {
  process.stderr.write(
    "Usage / 用法: check-spec-drift.mjs --staged | --range <A>..<B> | --push | --files <f…> | --hook [--host default|antigravity] | --worktree [--warn-only]\n",
  );
  process.exit(2);
}

function warn(msg) {
  output(`\x1b[33m[spec-dev guard] ${msg}\x1b[0m\n`);
}

function output(message) {
  if(warnOnly)notices.push(message.replace(/\x1b\[[0-9;]*m/g,'').trimEnd());
  else process.stderr.write(message);
}
