import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, symlinkSync, lstatSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
test("S26 不因同名搬移用户文档",()=>{
 for(const target of [false,true]){
  const dir=mkdtempSync(path.join(tmpdir(),"ec-glossary-"));
  try {
   mkdirSync(path.join(dir,"docs"));writeFileSync(path.join(dir,"docs/glossary.md"),"USER_GLOSSARY\n");
   if(target){mkdirSync(path.join(dir,".spec-dev"));writeFileSync(path.join(dir,".spec-dev/glossary.md"),"TARGET_KEEP\n");}
   for(const flags of [["--dry-run"],[]]){
    const result=spawnSync(process.execPath,[path.join(root,"guardrail/migrate-to-spec-dev.mjs"),"--repo",dir,...flags],{encoding:"utf8"});
    assert.equal(result.status,0,result.stderr);
    assert.equal(readFileSync(path.join(dir,"docs/glossary.md"),"utf8"),"USER_GLOSSARY\n");
    if(target)assert.equal(readFileSync(path.join(dir,".spec-dev/glossary.md"),"utf8"),"TARGET_KEEP\n");
    else assert.equal(existsSync(path.join(dir,".spec-dev/glossary.md")),false);
   }
  } finally { rmSync(dir,{recursive:true,force:true}); }
 }
});

test("migrate-to-spec-dev 跳过软链并仅二阶段精确重写实际迁走的目录引用", (t) => {
  const outer = mkdtempSync(path.join(tmpdir(), "migrate-safe-"));
  t.after(() => rmSync(outer, { recursive: true, force: true }));
  const repo = path.join(outer, "repo");
  const extDir = path.join(outer, "ext-adr");
  const extFile = path.join(outer, "ext-doc.md");
  mkdirSync(extDir, { recursive: true });
  writeFileSync(path.join(extDir, "0001.md"), "docs/2026-01-01-moved/spec/a.md\n");
  writeFileSync(extFile, "docs/2026-01-01-moved/spec/a.md\n");

  // docs/adr is a symlink to outside dir -> must not be moved or rewritten
  mkdirSync(path.join(repo, "docs/2026-01-01-moved/spec"), { recursive: true });
  mkdirSync(path.join(repo, "docs/2026-01-02-skipped/spec"), { recursive: true });
  mkdirSync(path.join(repo, ".spec-dev/2026-01-02-skipped/spec"), { recursive: true });
  symlinkSync(extDir, path.join(repo, "docs/adr"));
  symlinkSync(extFile, path.join(repo, "docs/2026-01-01-moved/spec/ext-link.md"));

  const movedDoc = [
    "- self: docs/2026-01-01-moved/spec/moved-design.md",
    "- bare-code: `docs/2026-01-01-moved`",
    "- bare-link: [dir](docs/2026-01-01-moved)",
    "- bare-eol: docs/2026-01-01-moved",
    "- sibling-prefix: docs/2026-01-01-moved-2/spec/other.md",
    "- url1: https://example.com/docs/adr/0001.md",
    "- url2: https://example.com/docs/2026-01-01-moved/spec/x.md",
    "- prefix1: mydocs/adr/x.md",
    "- prefix2: mydocs/2026-01-01-moved/spec/x.md",
    "- skipped: docs/2026-01-02-skipped/spec/s.md",
    "- unmoved-adr: docs/adr/0001.md",
  ].join("\n") + "\n";
  writeFileSync(path.join(repo, "docs/2026-01-01-moved/spec/moved-design.md"), movedDoc);
  writeFileSync(path.join(repo, "docs/2026-01-02-skipped/spec/s.md"), "skipped\n");
  writeFileSync(path.join(repo, ".spec-dev/2026-01-02-skipped/spec/existing.md"), "existing\n");

  const result = spawnSync(process.execPath, [path.join(root, "guardrail/migrate-to-spec-dev.mjs"), "--repo", repo], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);

  // External symlink targets must remain completely untouched
  assert.ok(lstatSync(path.join(repo, "docs/adr")).isSymbolicLink(), "docs/adr symlink must not be moved");
  assert.equal(readFileSync(path.join(extDir, "0001.md"), "utf8"), "docs/2026-01-01-moved/spec/a.md\n");
  assert.equal(readFileSync(extFile, "utf8"), "docs/2026-01-01-moved/spec/a.md\n");
  assert.ok(lstatSync(path.join(repo, ".spec-dev/2026-01-01-moved/spec/ext-link.md")).isSymbolicLink());

  // Rewritten content only rewrites the actually moved dir, never URLs, prefixes, skipped, or symlinked dirs
  const rewritten = readFileSync(path.join(repo, ".spec-dev/2026-01-01-moved/spec/moved-design.md"), "utf8");
  assert.match(rewritten, /- self: \.spec-dev\/2026-01-01-moved\/spec\/moved-design\.md/);
  assert.match(rewritten, /- bare-code: `\.spec-dev\/2026-01-01-moved`/);
  assert.match(rewritten, /- bare-link: \[dir\]\(\.spec-dev\/2026-01-01-moved\)/);
  assert.match(rewritten, /- bare-eol: \.spec-dev\/2026-01-01-moved\n/);
  assert.match(rewritten, /- sibling-prefix: docs\/2026-01-01-moved-2\/spec\/other\.md/);
  assert.match(rewritten, /- url1: https:\/\/example\.com\/docs\/adr\/0001\.md/);
  assert.match(rewritten, /- url2: https:\/\/example\.com\/docs\/2026-01-01-moved\/spec\/x\.md/);
  assert.match(rewritten, /- prefix1: mydocs\/adr\/x\.md/);
  assert.match(rewritten, /- prefix2: mydocs\/2026-01-01-moved\/spec\/x\.md/);
  assert.match(rewritten, /- skipped: docs\/2026-01-02-skipped\/spec\/s\.md/);
  assert.match(rewritten, /- unmoved-adr: docs\/adr\/0001\.md/);

  // L3: refuse symlinked .spec-dev target root
  const symRepo = path.join(outer, "sym-repo");
  const outsideTarget = path.join(outer, "outside-spec-dev");
  mkdirSync(path.join(symRepo, "docs/adr"), { recursive: true });
  mkdirSync(outsideTarget, { recursive: true });
  writeFileSync(path.join(symRepo, "docs/adr/0001.md"), "# ADR\n");
  symlinkSync(outsideTarget, path.join(symRepo, ".spec-dev"));
  const refused = spawnSync(process.execPath, [path.join(root, "guardrail/migrate-to-spec-dev.mjs"), "--repo", symRepo], { encoding: "utf8" });
  assert.notEqual(refused.status, 0, "symlinked .spec-dev targetRoot must be refused");
  assert.ok(existsSync(path.join(symRepo, "docs/adr/0001.md")), "source must remain untouched when targetRoot is symlinked");
});
