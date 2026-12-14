import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
function run(command, args, cwd = root, extraEnv = {}) {
  const result = spawnSync(command, args, { cwd, env: { ...env, ...extraEnv }, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  assert.equal(result.status, 0, `${command} ${args.join(" ")}\n${result.stderr}`);
  return result.stdout;
}
function temporary(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "spec-dev-distribution-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("npm / Pi package excludes repository specs and retains plugin runtime files", () => {
  const [pack] = JSON.parse(run("npm", ["pack", "--dry-run", "--ignore-scripts", "--json"]));
  const files = pack.files.map(({ path: name }) => name);
  const leaked = files.filter((name) => name.split("/").includes(".spec-dev"));
  assert.equal(leaked.length, 0, `repository specs leaked into npm package: ${leaked.slice(0, 3).join(", ")}`);
  for (const name of ["plugin.json", ".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".antigravity-plugin/plugin.json", "assets/logo.svg", "hooks.json", "hooks/hooks.json", "hooks/codex-hooks.json", "guardrail/install.mjs", "scripts/check-plugin.mjs", "scripts/status.mjs", "scripts/doctor.mjs", "scripts/validate-output.mjs", "scripts/lib/codex-hook-check.mjs", "scripts/lib/agy-hooks-manifest.mjs", "scripts/schemas/agent-plugin-1.0.0.json", "scripts/schemas/antigravity-plugin-1.0.0.json", "skills/exploring/SKILL.md", "LICENSE"]) {
    assert.ok(files.includes(name), `missing runtime file: ${name}`);
  }
  const leakedTests = files.filter((name) => name.startsWith("scripts/tests/"));
  assert.deepEqual(leakedTests, [], `test files leaked into npm package: ${leakedTests.slice(0, 3).join(", ")}`);
  for (const retired of ["guardrail/model-context.mjs", "guardrail/model-policy.md", "skills/requirement-analysis/references/model-collaboration.md", "scripts/tests/model-collaboration.test.mjs"]) {
    assert.ok(!files.includes(retired), `retired model-isolation file leaked into npm package: ${retired}`);
  }
});

test("Git source archives exclude .spec-dev without untracking source specs", (t) => {
  const dir = temporary(t);
  run("git", ["init", "-q"], dir);
  copyFileSync(path.join(root, ".gitattributes"), path.join(dir, ".gitattributes"));
  mkdirSync(path.join(dir, ".spec-dev", "feature"), { recursive: true });
  writeFileSync(path.join(dir, ".spec-dev", "feature", "design.md"), "source history\n");
  writeFileSync(path.join(dir, "plugin.json"), '{"name":"fixture"}\n');
  run("git", ["add", "."], dir);
  run("git", ["-c", "core.hooksPath=/dev/null", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture"], dir);
  run("git", ["archive", "--format=tar", "--output=package.tar", "HEAD"], dir);
  const files = run("tar", ["-tf", "package.tar"], dir).trim().split("\n");
  assert.ok(!files.some((name) => name.startsWith(".spec-dev/")), "repository specs leaked into Git archive");
  assert.ok(files.includes("plugin.json"));
  assert.match(run("git", ["ls-files", ".spec-dev"], dir), /design\.md/);
});

test("source marketplaces route Claude / Grok and Codex installs to the filtered Git branch", () => {
  for (const name of [".claude-plugin/marketplace.json", ".agents/plugins/marketplace.json"]) {
    const marketplace = JSON.parse(readFileSync(path.join(root, name), "utf8"));
    const source = marketplace.plugins.find((plugin) => plugin.name === "spec-dev").source;
    assert.equal(source.ref, "dist", `${name} still distributes the source checkout`);
    assert.equal(source.source, "url");
    assert.equal(source.url, "https://github.com/FlameMida/spec-dev.git");
  }
});

test("distribution resolves runner paths inside a running step, not job-level env", (t) => {
  const dir = temporary(t);
  const workflow = readFileSync(path.join(root, '.github/workflows/distribution.yml'), 'utf8');
  assert.doesNotMatch(workflow.split('    steps:')[0], /\$\{\{\s*runner\./);
  assert.doesNotMatch(workflow, /model-collaboration\.test\.mjs/);
  const step = workflow.split('      - name: Set package directory\n')[1]?.split('      - name:')[0];
  assert.ok(step, 'missing runtime directory initialization');
  const command = step.split('        run: ')[1].trim();
  const runnerTemp = path.join(dir, 'runner temp');
  const environmentFile = path.join(dir, 'step.env');
  run('bash', ['-eu', '-c', command], dir, { RUNNER_TEMP: runnerTemp, GITHUB_ENV: environmentFile });
  assert.equal(readFileSync(environmentFile, 'utf8').trim(), `PACKAGE_DIR=${runnerTemp}/spec-dev-package`);
});

test("built plugin is self-contained; Git publication excludes specs, updates safely, and rejects rollback", (t) => {
  const dir = temporary(t);
  const distribution = path.join(dir, "plugin");
  run(process.execPath, ["scripts/build-distribution.mjs", "--output", distribution]);
  assert.ok(!existsSync(path.join(distribution, ".spec-dev")));
  const claude = JSON.parse(readFileSync(path.join(distribution, ".claude-plugin/marketplace.json")));
  const codex = JSON.parse(readFileSync(path.join(distribution, ".agents/plugins/marketplace.json")));
  assert.equal(claude.plugins[0].source, "./");
  assert.deepEqual(codex.plugins[0].source, { source: "local", path: "./" });
  assert.match(run(process.execPath, ["scripts/check-plugin.mjs"], distribution), /Plugin package checks passed/);
  const gitDistribution = path.join(dir, 'git-plugin');
  run(process.execPath, ['scripts/build-distribution.mjs', '--output', gitDistribution, '--format', 'git']);
  assert.ok(existsSync(path.join(distribution, 'plugin.json')), 'portable archives retain their standard manifest');
  assert.ok(!existsSync(path.join(gitDistribution, 'plugin.json')), 'Git installs must use the host manifests for Codex hooks');
  const inventory = (base, directory = '') => readdirSync(path.join(base, directory), { withFileTypes: true })
    .flatMap(entry => entry.isDirectory() ? inventory(base, path.join(directory, entry.name)) : [path.join(directory, entry.name)]).sort();
  const portableFiles = inventory(distribution).filter(name => name !== 'plugin.json');
  assert.deepEqual(inventory(gitDistribution), portableFiles, 'only the portable root manifest differs');
  for (const name of portableFiles) {
    assert.deepEqual(readFileSync(path.join(gitDistribution, name)), readFileSync(path.join(distribution, name)), name);
  }
  for (const retired of ['guardrail/model-context.mjs', 'guardrail/model-policy.md', 'skills/requirement-analysis/references/model-collaboration.md']) {
    assert.ok(!existsSync(path.join(distribution, retired)), `retired file leaked into distribution: ${retired}`);
  }
  assert.ok(!existsSync(path.join(distribution, 'scripts/tests')), 'scripts/tests must not ship in portable distribution');
  assert.ok(!existsSync(path.join(gitDistribution, 'scripts/tests')), 'scripts/tests must not ship in git distribution');
  for (const retained of [".antigravity-plugin/plugin.json", "assets/logo.svg", "hooks.json", 'scripts/check-plugin.mjs', 'scripts/status.mjs', 'scripts/doctor.mjs', 'scripts/validate-output.mjs', 'scripts/lib/codex-hook-check.mjs', 'scripts/lib/agy-hooks-manifest.mjs', 'scripts/schemas/agent-plugin-1.0.0.json', 'scripts/schemas/antigravity-plugin-1.0.0.json']) {
    assert.ok(existsSync(path.join(distribution, retained)), `portable distribution missing ${retained}`);
    assert.ok(existsSync(path.join(gitDistribution, retained)), `git distribution missing ${retained}`);
  }
  const noticeRepo = path.join(dir, 'notice-repo');
  mkdirSync(path.join(noticeRepo, '.specs/demo'), { recursive: true });
  run('git', ['init', '-q'], noticeRepo);
  writeFileSync(path.join(noticeRepo, '.specs/demo/demo.md'), '---\nspec_dev:\n  status: active\n---\n# Demo\n');
  run('git', ['add', '.specs/demo/demo.md'], noticeRepo);
  for (const pluginRoot of [distribution, gitDistribution]) {
    for (const config of ['hooks/hooks.json', 'hooks/codex-hooks.json']) {
      const hook = JSON.parse(readFileSync(path.join(pluginRoot, config), 'utf8')).hooks.SessionStart
        .flatMap(group => group.hooks).find(item => item.command.includes('session-context.mjs'));
      const notice = run('sh', ['-c', hook.command], noticeRepo, { CLAUDE_PLUGIN_ROOT: pluginRoot });
      const output = JSON.parse(notice).hookSpecificOutput;
      assert.equal(output.hookEventName, 'SessionStart');
      assert.match(output.additionalContext, /1 spec\(s\): 1 active/);
    }
  }
  const existing = spawnSync(process.execPath, [path.join(root, "scripts/build-distribution.mjs"), "--output", distribution], { env, encoding: "utf8" });
  assert.notEqual(existing.status, 0);
  assert.match(existing.stderr, /already exists/);
  assert.ok(existsSync(path.join(distribution, "skills/exploring/SKILL.md")));

  // Run the workflow's actual publishing step against an isolated bare remote.
  const workflow = readFileSync(path.join(root, ".github/workflows/distribution.yml"), "utf8");
  const step = workflow.split("      - name: Publish filtered Git branch\n")[1].split("      - uses:")[0];
  const publish = step.split("        run: |\n")[1].split("\n").map((line) => line.replace(/^ {10}/, "")).join("\n");
  assert.match(step, /PACKAGE_DIR: \$\{\{ runner\.temp \}\}\/spec-dev-git-package/, 'publish the Git format, not the portable archive directory');
  const source = path.join(dir, "source");
  const remote = path.join(dir, "remote.git");
  mkdirSync(path.join(source, ".spec-dev"), { recursive: true });
  writeFileSync(path.join(source, ".spec-dev/private.md"), "source only\n");
  run("git", ["init", "-q", "--initial-branch=main"], source);
  run("git", ["add", "."], source);
  run("git", ["-c", "core.hooksPath=/dev/null", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "source"], source);
  run("git", ["init", "--bare", "-q", remote], dir);
  run("git", ["remote", "add", "origin", remote], source);
  run("git", ["push", "origin", "main"], source);
  const metadata = JSON.parse(readFileSync(path.join(distribution, "package.json")));
  const publishEnv = { RUNNER_TEMP: dir, PACKAGE_DIR: gitDistribution, RELEASE_TAG: `v${metadata.version}` };
  run("bash", ["-c", publish], source, publishEnv);
  const ref = () => run("git", ["ls-remote", "origin", "refs/heads/dist"], source).split(/\s/)[0];
  const first = ref();
  run("bash", ["-c", publish], source, publishEnv);
  assert.equal(ref(), first, "unchanged rebuild should be idempotent");

  const installed = path.join(dir, "installed");
  run("git", ["clone", "--quiet", "--single-branch", "--branch", "dist", remote, installed], dir);
  assert.ok(!existsSync(path.join(installed, ".spec-dev")));
  assert.ok(!existsSync(path.join(installed, 'plugin.json')));
  assert.ok(existsSync(path.join(installed, '.codex-plugin/plugin.json')));
  assert.ok(existsSync(path.join(installed, '.claude-plugin/plugin.json')));
  assert.ok(existsSync(path.join(installed, '.antigravity-plugin/plugin.json')));
  assert.ok(existsSync(path.join(installed, 'assets/logo.svg')));
  assert.ok(existsSync(path.join(installed, 'hooks.json')));
  assert.ok(existsSync(path.join(installed, 'scripts/lib/agy-hooks-manifest.mjs')));
  assert.ok(existsSync(path.join(installed, 'scripts/schemas/antigravity-plugin-1.0.0.json')));
  assert.equal(run("git", ["log", "--oneline", "--all", "--", ".spec-dev"], installed), "", "dist must not inherit source history");
  assert.ok(existsSync(path.join(installed, "guardrail/install.mjs")));

  writeFileSync(path.join(gitDistribution, "README.md"), "Changed same version\n");
  const rejected = () => spawnSync("bash", ["-c", publish], { cwd: source, env: { ...env, ...publishEnv }, encoding: "utf8" });
  assert.notEqual(rejected().status, 0, "changed same-version package must be rejected");
  assert.equal(ref(), first);
  const next = metadata.version.split(".").map(Number);
  next[2]++;
  writeFileSync(path.join(gitDistribution, "package.json"), JSON.stringify({ ...metadata, version: next.join(".") }));
  run("bash", ["-c", publish], source, { ...publishEnv, RELEASE_TAG: `v${next.join(".")}` });
  const second = ref();
  assert.notEqual(second, first);
  run("git", ["fetch", "origin", "dist"], source);
  assert.equal(run("git", ["rev-parse", `${second}^`], source).trim(), first, "updates must preserve dist history without force push");
  writeFileSync(path.join(gitDistribution, "package.json"), JSON.stringify(metadata));
  assert.notEqual(rejected().status, 0, "older release must not overwrite dist");
  assert.equal(ref(), second);
  assert.ok(existsSync(path.join(source, ".spec-dev/private.md")), "source specs must remain untouched");
});

test('unknown distribution formats fail before creating output', t => {
  const dir = temporary(t);
  const output = path.join(dir, 'invalid');
  const result = spawnSync(process.execPath, [path.join(root, 'scripts/build-distribution.mjs'), '--output', output, '--format', 'typo'], { env, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Unsupported distribution format/);
  assert.ok(!existsSync(output));
});
