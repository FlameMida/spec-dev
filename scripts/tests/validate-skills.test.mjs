import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensureSafeVenvDir, findQuickValidate } from "../validate-skills.mjs";

test("ensureSafeVenvDir checks only the leaf venv directory and rejects symlinks or loose permissions", (t) => {
  const base = mkdtempSync(path.join(os.tmpdir(), "spec-dev-venv-check-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));

  // 1) Non-existent leaf under a symlinked parent (simulates macOS /tmp -> /private/tmp) is allowed
  const realParent = path.join(base, "real-parent");
  const symlinkParent = path.join(base, "symlink-parent");
  mkdirSync(realParent, { recursive: true });
  symlinkSync(realParent, symlinkParent);
  assert.doesNotThrow(() => ensureSafeVenvDir(path.join(symlinkParent, "venv-new")));

  // 2) Existing 0700 directory containing an internal bin/python symlink is allowed
  const goodVenv = path.join(symlinkParent, "venv-good");
  mkdirSync(path.join(goodVenv, "bin"), { recursive: true });
  chmodSync(goodVenv, 0o700);
  symlinkSync(process.execPath, path.join(goodVenv, "bin", "python"));
  assert.doesNotThrow(() => ensureSafeVenvDir(goodVenv));

  // 3) Leaf directory itself as a symlink (pointing to real dir or dangling) must be rejected
  const realDir = path.join(base, "target-dir");
  mkdirSync(realDir, { mode: 0o700 });
  const symlinkLeaf = path.join(base, "venv-symlink");
  symlinkSync(realDir, symlinkLeaf);
  assert.throws(() => ensureSafeVenvDir(symlinkLeaf), /symlink/i);

  const danglingLeaf = path.join(base, "venv-dangling");
  symlinkSync("/nonexistent/venv-target", danglingLeaf);
  assert.throws(() => ensureSafeVenvDir(danglingLeaf), /symlink/i);

  // 4) Non-0700 permissions on POSIX must be rejected
  if (process.platform !== "win32" && typeof process.getuid === "function") {
    const wideVenv = path.join(base, "venv-wide");
    mkdirSync(wideVenv, { mode: 0o755 });
    chmodSync(wideVenv, 0o755);
    assert.throws(() => ensureSafeVenvDir(wideVenv), /0700|permission/i);
  }
});

test("findQuickValidate discovers skill-creator under .agents/skills and .claude/skills", (t) => {
  for (const rel of [
    ".agents/skills/skill-creator/scripts/quick_validate.py",
    ".claude/skills/skill-creator/scripts/quick_validate.py",
  ]) {
    const home = mkdtempSync(path.join(os.tmpdir(), "spec-dev-home-"));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    const target = path.join(home, rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, "# stub\n");
    const found = findQuickValidate({ env: {}, homeDir: home });
    assert.equal(found, path.resolve(target));
  }
});
