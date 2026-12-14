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
  for (const name of ["plugin.json", ".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".antigravity-plugin/plugin.json", "assets/logo.svg", "hooks.json", "hooks/hooks.json", "hooks/codex-hooks.json", "guardrail/install.mjs", "scripts/check-plugin.mjs", "scripts/status.mjs", "scripts/doctor.mjs", "scripts/validate-output.mjs", "scripts/lib/codex-hook-check.mjs", "scripts/lib/agy-hooks-manifest.mjs", "scripts/lib/agy-plugin-check.mjs", "scripts/schemas/agent-plugin-1.0.0.json", "scripts/schemas/antigravity-plugin-1.0.0.json", "skills/exploring/SKILL.md", "LICENSE"]) {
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
  const jobsBody = workflow.split(/\njobs:\n/)[1] ?? "";
  for (const jobChunk of jobsBody.split(/\n(?=  [a-zA-Z0-9_-]+:\n)/).filter(Boolean)) {
    const jobHeader = jobChunk.split('    steps:')[0];
    assert.doesNotMatch(jobHeader, /\$\{\{\s*runner\./, `job-level runner.* expression forbidden:\n${jobHeader}`);
  }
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
  for (const retained of [".antigravity-plugin/plugin.json", "assets/logo.svg", "hooks.json", 'scripts/check-plugin.mjs', 'scripts/status.mjs', 'scripts/doctor.mjs', 'scripts/validate-output.mjs', 'scripts/lib/codex-hook-check.mjs', 'scripts/lib/agy-hooks-manifest.mjs', 'scripts/lib/agy-plugin-check.mjs', 'scripts/schemas/agent-plugin-1.0.0.json', 'scripts/schemas/antigravity-plugin-1.0.0.json']) {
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
  assert.ok(existsSync(path.join(installed, 'scripts/lib/agy-plugin-check.mjs')));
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

function splitWorkflowJobs(yamlText) {
  const jobsPart = yamlText.split(/\njobs:\n/)[1];
  assert.ok(jobsPart, "workflow missing jobs: section");
  const jobs = {};
  const chunks = jobsPart.split(/\n(?=  [a-zA-Z0-9_-]+:\n)/);
  for (const chunk of chunks) {
    const trimmed = chunk.startsWith("  ") ? chunk : `  ${chunk}`;
    const m = trimmed.match(/^  ([a-zA-Z0-9_-]+):\n([\s\S]*)$/);
    if (m) jobs[m[1]] = m[2];
  }
  return jobs;
}

function extractStepRunScript(jobBody, stepName) {
  const marker = `      - name: ${stepName}\n`;
  const idx = jobBody.indexOf(marker);
  assert.notEqual(idx, -1, `missing step "${stepName}"`);
  const after = jobBody.slice(idx + marker.length);
  const nextStepIdx = after.search(/\n      - (?:name|uses):/);
  const block = nextStepIdx === -1 ? after : after.slice(0, nextStepIdx);
  const runMatch = block.match(/        run: \|\n([\s\S]*)$/);
  assert.ok(runMatch, `step "${stepName}" must use multiline run: | script`);
  return runMatch[1]
    .split("\n")
    .map((line) => line.replace(/^ {10}/, ""))
    .join("\n");
}

function assertValidWorkflowYaml(filePath, yamlText) {
  // 禁止在流式 YAML 映射 { ... } 中写未加引号的 ${{ ... }} 表达式
  for (const line of yamlText.split(/\r?\n/)) {
    const stripped = line.replace(/#.*$/, "");
    if (/^\s*-\s*run:|^\s*run:/.test(stripped)) continue;
    assert.doesNotMatch(
      stripped,
      /:\s*\{[^}]*\$\{\{/,
      `${path.basename(filePath)} must not use unquoted \${{ }} inside flow YAML mapping: ${line}`,
    );
  }
  // 如系统具备 ruby 或 python3+yaml，使用标准 YAML 解析器加载验证
  const rubyCheck = spawnSync("ruby", ["-ryaml", "-e", "YAML.load_file(ARGV[0])", filePath], { encoding: "utf8" });
  if (!rubyCheck.error) {
    assert.equal(rubyCheck.status, 0, `${path.basename(filePath)} failed Ruby YAML.load_file:\n${rubyCheck.stderr}`);
    return;
  }
  const pyCheck = spawnSync("python3", ["-c", "import sys, yaml; yaml.safe_load(open(sys.argv[1], encoding='utf-8'))", filePath], {
    encoding: "utf8",
  });
  if (!pyCheck.error && !/No module named ['"]yaml['"]/.test(pyCheck.stderr || "")) {
    assert.equal(pyCheck.status, 0, `${path.basename(filePath)} failed Python yaml.safe_load:\n${pyCheck.stderr}`);
  }
}

test("Scenario: 发布流水线权限收敛、提交绑定、矩阵前置与单次发布解耦", (t) => {
  const testWfPath = path.join(root, ".github/workflows/test.yml");
  const distWfPath = path.join(root, ".github/workflows/distribution.yml");
  const testWf = readFileSync(testWfPath, "utf8");
  const distWf = readFileSync(distWfPath, "utf8");

  assertValidWorkflowYaml(testWfPath, testWf);
  assertValidWorkflowYaml(distWfPath, distWf);

  const distJobs = splitWorkflowJobs(distWf);
  for (const jobName of ["prepare", "validate-codex", "validate-matrix", "distribute"]) {
    assert.ok(distJobs[jobName], `distribution.yml must define job "${jobName}"`);
  }

  // 1. 两份工作流（distribution.yml 限定 validate-matrix）的 6 组矩阵、安装路径、core.autocrlf 与独立 step 校验
  const matrixTargets = [
    ["test.yml", testWf],
    ["distribution.yml#validate-matrix", distJobs["validate-matrix"]],
  ];
  const expectedRunners = ["ubuntu-22.04", "ubuntu-24.04", "macos-15", "macos-26", "windows-2022", "windows-2025"];
  for (const [label, body] of matrixTargets) {
    for (const runner of expectedRunners) {
      assert.ok(body.includes(runner), `${label} missing matrix runner ${runner}`);
    }
    assert.match(body, /shell:\s*bash/, `${label} Unix install must specify shell: bash`);
    assert.match(body, /set -euo pipefail[\s\S]*https:\/\/antigravity\.google\/cli\/install\.sh/, `${label} Unix install must use set -euo pipefail and install.sh`);
    assert.match(body, /\$HOME\/\.local\/bin/, `${label} Unix install must add $HOME/.local/bin to GITHUB_PATH`);
    assert.match(body, /https:\/\/antigravity\.google\/cli\/install\.ps1/, `${label} Windows install must use install.ps1`);
    assert.match(body, /LOCALAPPDATA[\s\S]*agy\\bin/, `${label} Windows install must use $env:LOCALAPPDATA\\agy\\bin`);
    assert.doesNotMatch(body, /USERPROFILE\\\.local\\bin/, `${label} must not use wrong $env:USERPROFILE\\.local\\bin`);

    // Windows 检出前设 core.autocrlf false
    const autocrlfIdx = body.indexOf("git config --global core.autocrlf false");
    const checkoutIdx = body.indexOf("actions/checkout@v4");
    assert.ok(autocrlfIdx !== -1 && checkoutIdx !== -1 && autocrlfIdx < checkoutIdx, `${label} must set core.autocrlf false before checkout`);

    // 独立 step 拆分（每条原生命令在独立 step 的 run 下）
    const stepBlocks = body.split(/\n      - (?=name:|uses:)/).slice(1);
    const stepsWith = (re) => stepBlocks.filter((s) => re.test(s));
    assert.ok(stepsWith(/Get-Command agy/).length >= 1, `${label} missing dedicated Windows Get-Command agy step`);
    const agyValSteps = stepsWith(/node scripts\/check-plugin\.mjs --agy-validate --require-agy/);
    const skillSizeSteps = stepsWith(/node scripts\/validate-skills\.mjs --size-only/);
    const openaiSyncSteps = stepsWith(/node scripts\/check-openai-sync\.mjs/);
    assert.equal(agyValSteps.length, 1, `${label} must have dedicated --agy-validate --require-agy step`);
    assert.equal(skillSizeSteps.length, 1, `${label} must have dedicated validate-skills --size-only step`);
    assert.equal(openaiSyncSteps.length, 1, `${label} must have dedicated check-openai-sync step`);
    assert.notEqual(agyValSteps[0], skillSizeSteps[0], `${label} must split --agy-validate and validate-skills into separate steps`);
    assert.notEqual(skillSizeSteps[0], openaiSyncSteps[0], `${label} must split validate-skills and check-openai-sync into separate steps`);
    assert.doesNotMatch(agyValSteps[0], /npm test|node --test/, `${label} must split tests into separate step`);
  }

  // 2. distribution.yml 权限收敛、checkout persist-credentials: false、无 job 级凭据、提交绑定与步骤顺序
  const distTop = distWf.split(/\njobs:\n/)[0];
  assert.match(distTop, /permissions:\s*\n\s+contents:\s*read/, "top-level distribution.yml permissions must be contents: read");
  assert.doesNotMatch(distTop, /contents:\s*write/, "top-level distribution.yml must not grant contents: write");

  for (const jobName of ["prepare", "validate-codex", "validate-matrix"]) {
    assert.doesNotMatch(distJobs[jobName], /contents:\s*write/, `${jobName} must remain read-only`);
  }
  assert.match(distJobs.distribute, /permissions:\s*\n\s+contents:\s*write/, "distribute job must declare contents: write");
  assert.match(distJobs.distribute, /needs:\s*\[prepare,\s*validate-codex,\s*validate-matrix\]/);
  assert.doesNotMatch(distJobs.distribute, /\bmatrix:/, "distribute must be a single non-matrix job");
  assert.doesNotMatch(distJobs.distribute, /@openai\/codex/, "distribute must not install Codex");
  assert.doesNotMatch(distJobs.distribute, /node --test/, "distribute must not run pre-publish validation tests");

  // 全部 4 个 job 的 actions/checkout@v4 均带 persist-credentials: false 且无 job 级凭据 env
  for (const jobName of ["prepare", "validate-codex", "validate-matrix", "distribute"]) {
    const body = distJobs[jobName];
    const header = body.split("    steps:")[0];
    assert.doesNotMatch(header, /GITHUB_TOKEN|GH_TOKEN/, `${jobName} must not set token in job-level env`);
    const checkoutMatch = body.match(/uses:\s*actions\/checkout@v4[\s\S]*?(?=\n      - )/);
    assert.ok(checkoutMatch, `${jobName} missing actions/checkout@v4`);
    assert.match(checkoutMatch[0], /persist-credentials:\s*false/, `${jobName} checkout must set persist-credentials: false`);
  }

  // prepare outputs + push/workflow_dispatch 分支检出
  assert.match(distJobs.prepare, /outputs:\s*\n\s+tag:\s*\$\{\{\s*steps\.resolve\.outputs\.tag\s*\}\}\s*\n\s+sha:\s*\$\{\{\s*steps\.resolve\.outputs\.sha\s*\}\}/);
  assert.match(distJobs.prepare, /github\.event_name == 'push' && github\.sha \|\| format\('refs\/tags\/\{0\}', inputs\.tag\)/);
  assert.match(distJobs.prepare, /id:\s*resolve/);

  // validate-codex 承接 Codex 安装、--codex-validate 与发版单测
  assert.match(distJobs["validate-codex"], /@openai\/codex@0\.164\.0/);
  assert.match(distJobs["validate-codex"], /node scripts\/check-plugin\.mjs --codex-validate/);
  assert.match(distJobs["validate-codex"], /node --test[\s\S]*distribution\.test\.mjs/);

  // 三个下游 job 均检出并做非空核验 needs.prepare.outputs.sha
  for (const jobName of ["validate-codex", "validate-matrix", "distribute"]) {
    const body = distJobs[jobName];
    assert.match(body, /ref:\s*\$\{\{\s*needs\.prepare\.outputs\.sha\s*\}\}/, `${jobName} must checkout needs.prepare.outputs.sha`);
    assert.match(body, /needs\.prepare\.outputs\.sha[\s\S]*rev-parse HEAD|EXPECTED_SHA/, `${jobName} must verify non-empty needs.prepare.outputs.sha`);
  }

  // distribute 步骤严格顺序且 Publish filtered Git branch 紧接 actions/upload-artifact@v4
  const dBody = distJobs.distribute;
  const idxBuild = dBody.indexOf("      - name: Build filtered plugin and archives\n");
  const idxVerifyDist = dBody.indexOf("      - name: Verify remote tag before publishing dist\n");
  const idxPublishDist = dBody.indexOf("      - name: Publish filtered Git branch\n");
  const idxUpload = dBody.indexOf("      - uses: actions/upload-artifact@v4\n");
  const idxVerifyRel = dBody.indexOf("      - name: Verify remote tag before publishing GitHub Release\n");
  const idxPublishRel = dBody.indexOf("      - name: Publish GitHub Release\n");
  assert.ok(
    idxBuild !== -1 &&
      idxBuild < idxVerifyDist &&
      idxVerifyDist < idxPublishDist &&
      idxPublishDist < idxUpload &&
      idxUpload < idxVerifyRel &&
      idxVerifyRel < idxPublishRel,
    "distribute steps must follow exact order: Build -> Verify dist -> Publish dist -> Upload artifact -> Verify Release -> Publish Release",
  );
  const betweenPublishAndUpload = dBody.slice(idxPublishDist + 1, idxUpload);
  assert.doesNotMatch(betweenPublishAndUpload, /\n      - name:/, "no step may be inserted between Publish filtered Git branch and upload-artifact");

  // 3. prepare 事件绑定与 distribute 双点远端 tag 复核真实行为测试（隔离 bare remote，剥离 GITHUB_TOKEN/GH_TOKEN）
  const prepareScript = extractStepRunScript(distJobs.prepare, "Verify release tag and resolve immutable commit SHA");
  const verifyDistScript = extractStepRunScript(distJobs.distribute, "Verify remote tag before publishing dist");
  const verifyRelScript = extractStepRunScript(distJobs.distribute, "Verify remote tag before publishing GitHub Release");

  const bareEnv = Object.fromEntries(
    Object.entries(env).filter(([k]) => !["GITHUB_TOKEN", "GH_TOKEN"].includes(k)),
  );
  const runScript = (scriptBody, cwd, extraEnv) =>
    spawnSync("bash", ["-euo", "pipefail", "-c", scriptBody], {
      cwd,
      env: { ...bareEnv, ...extraEnv },
      encoding: "utf8",
    });

  const dir = temporary(t);
  const remote = path.join(dir, "remote.git");
  const work = path.join(dir, "work");
  run("git", ["init", "--bare", "-q", remote], dir);
  run("git", ["init", "-q", "-b", "main", work], dir);
  run("git", ["config", "user.name", "Test"], work);
  run("git", ["config", "user.email", "test@example.invalid"], work);
  run("git", ["config", "commit.gpgSign", "false"], work);
  run("git", ["config", "tag.gpgSign", "false"], work);
  run("git", ["remote", "add", "origin", remote], work);

  const commitVersion = (ver, note) => {
    writeFileSync(path.join(work, "package.json"), JSON.stringify({ name: "spec-dev", version: ver }, null, 2) + "\n");
    writeFileSync(path.join(work, "note.txt"), `${note}\n`);
    run("git", ["add", "."], work);
    run("git", ["-c", "core.hooksPath=/dev/null", "commit", "-qm", note], work);
    return run("git", ["rev-parse", "HEAD"], work).trim();
  };

  const shaA = commitVersion("1.0.0", "commit A");
  const shaB = commitVersion("1.0.1", "commit B (target)");
  const shaC = commitVersion("1.0.1", "commit C (same version retarget)");
  run("git", ["push", "-q", "origin", "main"], work);

  // ① prepare 在 push 下：附注 tag（peeled ^{}）与轻量 tag 均等于 GITHUB_SHA 时通过
  run("git", ["checkout", "-q", shaB], work);
  run("git", ["tag", "-a", "v1.0.1", "-m", "annotated", shaB], work);
  run("git", ["push", "-q", "origin", "refs/tags/v1.0.1"], work);
  const outPushAnn = path.join(dir, "out-push-ann.txt");
  let res = runScript(prepareScript, work, {
    RELEASE_TAG: "v1.0.1",
    GITHUB_EVENT_NAME: "push",
    GITHUB_SHA: shaB,
    GITHUB_OUTPUT: outPushAnn,
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.equal(readFileSync(outPushAnn, "utf8").trim(), `tag=v1.0.1\nsha=${shaB}`);

  // 轻量 tag 同样通过
  run("git", ["tag", "-f", "v1.0.1", shaB], work);
  run("git", ["push", "-q", "--force", "origin", "refs/tags/v1.0.1"], work);
  const outPushLight = path.join(dir, "out-push-light.txt");
  res = runScript(prepareScript, work, {
    RELEASE_TAG: "v1.0.1",
    GITHUB_EVENT_NAME: "push",
    GITHUB_SHA: shaB,
    GITHUB_OUTPUT: outPushLight,
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.equal(readFileSync(outPushLight, "utf8").trim(), `tag=v1.0.1\nsha=${shaB}`);

  // ② prepare 在 push 排队期 tag 改指另一同版本号提交 C（remote_tag_sha !== GITHUB_SHA）时拒绝
  run("git", ["tag", "-af", "v1.0.1", "-m", "retargeted", shaC], work);
  run("git", ["push", "-q", "--force", "origin", "refs/tags/v1.0.1"], work);
  const outPushDrift = path.join(dir, "out-push-drift.txt");
  writeFileSync(outPushDrift, "");
  res = runScript(prepareScript, work, {
    RELEASE_TAG: "v1.0.1",
    GITHUB_EVENT_NAME: "push",
    GITHUB_SHA: shaB,
    GITHUB_OUTPUT: outPushDrift,
  });
  assert.equal(res.status, 1, "push with moved remote tag must fail");
  assert.equal(readFileSync(outPushDrift, "utf8").trim(), "");

  // ③ prepare 在 workflow_dispatch 下：触发 GITHUB_SHA（提交 A）异于目标 tag 提交 B，输出 sha=提交 B
  run("git", ["tag", "-af", "v1.0.1", "-m", "target B", shaB], work);
  run("git", ["push", "-q", "--force", "origin", "refs/tags/v1.0.1"], work);
  run("git", ["checkout", "-q", shaB], work);
  const outDispOk = path.join(dir, "out-disp-ok.txt");
  res = runScript(prepareScript, work, {
    RELEASE_TAG: "v1.0.1",
    GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_SHA: shaA,
    GITHUB_OUTPUT: outDispOk,
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.equal(readFileSync(outDispOk, "utf8").trim(), `tag=v1.0.1\nsha=${shaB}`);

  // ④ prepare 在 workflow_dispatch checkout 后远端 tag 由提交 B 改指同版本号提交 C -> 拒绝且无输出
  run("git", ["tag", "-af", "v1.0.1", "-m", "moved to C", shaC], work);
  run("git", ["push", "-q", "--force", "origin", "refs/tags/v1.0.1"], work);
  const outDispDrift = path.join(dir, "out-disp-drift.txt");
  writeFileSync(outDispDrift, "");
  res = runScript(prepareScript, work, {
    RELEASE_TAG: "v1.0.1",
    GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_SHA: shaA,
    GITHUB_OUTPUT: outDispDrift,
  });
  assert.equal(res.status, 1, "workflow_dispatch with moved tag must fail");
  assert.match(res.stderr + res.stdout, /SHA|match|mismatch|不一致|differ/i);
  assert.equal(readFileSync(outDispDrift, "utf8").trim(), "");

  // ⑤ 两个 distribute 复核步骤分别验证五场景
  for (const [label, verifyScript] of [
    ["verify-dist", verifyDistScript],
    ["verify-release", verifyRelScript],
  ]) {
    // 5a. 附注 tag 匹配（优先 peeled ^{}）
    run("git", ["tag", "-af", "v1.0.1", "-m", "annotated B", shaB], work);
    run("git", ["push", "-q", "--force", "origin", "refs/tags/v1.0.1"], work);
    res = runScript(verifyScript, work, { RELEASE_TAG: "v1.0.1", EXPECTED_SHA: shaB });
    assert.equal(res.status, 0, `${label} annotated match failed: ${res.stderr}`);

    // 5b. 轻量 tag 匹配（回退直接 ref）
    run("git", ["tag", "-f", "v1.0.1", shaB], work);
    run("git", ["push", "-q", "--force", "origin", "refs/tags/v1.0.1"], work);
    res = runScript(verifyScript, work, { RELEASE_TAG: "v1.0.1", EXPECTED_SHA: shaB });
    assert.equal(res.status, 0, `${label} lightweight match failed: ${res.stderr}`);

    // 5c. tag 改指另一提交拒绝
    run("git", ["tag", "-af", "v1.0.1", "-m", "moved C", shaC], work);
    run("git", ["push", "-q", "--force", "origin", "refs/tags/v1.0.1"], work);
    res = runScript(verifyScript, work, { RELEASE_TAG: "v1.0.1", EXPECTED_SHA: shaB });
    assert.notEqual(res.status, 0, `${label} moved tag must be rejected`);

    // 5d. 远端缺失 tag 拒绝
    run("git", ["push", "-q", "origin", ":refs/tags/v1.0.1"], work);
    res = runScript(verifyScript, work, { RELEASE_TAG: "v1.0.1", EXPECTED_SHA: shaB });
    assert.notEqual(res.status, 0, `${label} missing remote tag must be rejected`);

    // 5e. 远端查询失败拒绝
    run("git", ["remote", "set-url", "origin", path.join(dir, "nonexistent-remote.git")], work);
    res = runScript(verifyScript, work, { RELEASE_TAG: "v1.0.1", EXPECTED_SHA: shaB });
    assert.notEqual(res.status, 0, `${label} failed remote query must be rejected`);
    run("git", ["remote", "set-url", "origin", remote], work);
  }

  // 确认 .git/config 未持久化任何认证 header
  const gitConfig = readFileSync(path.join(work, ".git/config"), "utf8");
  assert.doesNotMatch(gitConfig, /extraheader/i, ".git/config must not persist authentication headers");
});
