import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && !key.startsWith('SPEC_DEV_')));
const read = file => JSON.parse(readFileSync(file, 'utf8'));

function run(command, args, cwd, options = {}) {
  const result = spawnSync(command, args, { cwd, env, encoding: 'utf8', ...options });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout;
}

function fixture(t) {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spec-dev-hook-protocol-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  run('git', ['init', '-q'], dir);
  mkdirSync(path.join(dir, '.spec-dev/demo/spec'), { recursive: true });
  writeFileSync(path.join(dir, '.spec-dev/demo/spec/demo-design.md'), '---\nspec_dev:\n  status: active\n  covers: [src/app.mjs]\n---\n# Demo\n');
  mkdirSync(path.join(dir, 'src'));
  writeFileSync(path.join(dir, 'src/app.mjs'), 'export const value = 1;\n');
  run('git', ['add', '.'], dir);
  run('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture'], dir);
  return dir;
}

// Both hosts accept these context-only envelopes. In particular, Codex treats
// any stdout beginning with '[' as JSON, so a bracketed plain-text banner fails.
function contextOutput(stdout, event) {
  const output = JSON.parse(stdout);
  assert.deepEqual(Object.keys(output), ['hookSpecificOutput']);
  assert.deepEqual(Object.keys(output.hookSpecificOutput).sort(), ['additionalContext', 'hookEventName']);
  assert.equal(output.hookSpecificOutput.hookEventName, event);
  assert.equal(typeof output.hookSpecificOutput.additionalContext, 'string');
  assert.ok(output.hookSpecificOutput.additionalContext.length > 0);
  return output.hookSpecificOutput.additionalContext;
}

for (const installed of [false, true]) {
  test(`${installed ? 'installed project' : 'plugin'} lifecycle commands emit valid context for every declared event`, t => {
    const dir = fixture(t);
    if (installed) run(process.execPath, [path.join(root, 'guardrail/install.mjs'), '--repo', dir, '--no-git-hook', '--no-ci'], dir);
    const configs = installed
      ? [['claude', path.join(dir, '.claude/settings.json')], ['codex', path.join(dir, '.codex/hooks.json')]]
      : [['claude', path.join(root, 'hooks/hooks.json')], ['codex', path.join(root, 'hooks/codex-hooks.json')]];
    for (const [host, file] of configs) {
      for (const [event, groups] of Object.entries(read(file).hooks)) {
        if (['PreToolUse', 'Stop'].includes(event)) continue;
        assert.equal(event, 'SessionStart', `${host} ${file} should only declare SessionStart lifecycle hook, got ${event}`);
        for (const hook of groups.flatMap(group => group.hooks)) {
          assert.ok(hook.command.includes('session-context.mjs'), `unexpected lifecycle hook command: ${hook.command}`);
          assert.ok(!hook.command.includes('model-context.mjs'), `retired model-context hook must not remain: ${hook.command}`);
          const input = { hook_event_name: event, source: 'startup' };
          const output = run(hook.command, [], dir, {
            shell: true, input: JSON.stringify(input),
            env: { ...env, CLAUDE_PLUGIN_ROOT: root },
          });
          const context = contextOutput(output, event);
          assert.match(context, /1 spec\(s\): 1 active/);
        }
      }
    }
  });
}

test('session notice keeps CLI diagnostics and silent skips separate from hook JSON', t => {
  const dir = fixture(t);
  const script = path.join(root, 'guardrail/session-context.mjs');
  const input = JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup' });
  assert.match(run(process.execPath, [script, '--explain'], dir, { input }), /^decision: inject/);
  const empty = path.join(dir, 'empty-repo');
  mkdirSync(empty);
  run('git', ['init', '-q'], empty);
  assert.equal(run(process.execPath, [script], empty, { input }), '');
  const nonGit = mkdtempSync(path.join(os.tmpdir(), 'spec-dev-hook-nongit-'));
  t.after(() => rmSync(nonGit, { recursive: true, force: true }));
  assert.equal(run(process.execPath, [script], nonGit, { input }), '');
});

test('installed edit guards reject writes while Stop reports drift without blocking', t => {
  const dir = fixture(t);
  run(process.execPath, [path.join(root, 'guardrail/install.mjs'), '--repo', dir, '--no-git-hook', '--no-ci'], dir);
  for (const file of ['.claude/settings.json', '.codex/hooks.json']) {
    const hooks = read(path.join(dir, file)).hooks;
    const command = hooks.PreToolUse.flatMap(group => group.hooks)[0].command;
    for (const [filePath, expected] of [['README.md', 0], ['src/app.mjs', 2]]) {
      const result = spawnSync(command, { shell: true, cwd: dir, env, encoding: 'utf8', input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: filePath } }) });
      assert.equal(result.status, expected, result.stderr);
      assert.equal(result.stdout, '');
      if (expected === 2) assert.match(result.stderr, /drift guard/);
    }
  }
  const stop = read(path.join(dir, '.claude/settings.json')).hooks.Stop[0].hooks[0].command;
  const invoke = active => spawnSync(stop, { shell: true, cwd: dir, env, encoding: 'utf8', input: JSON.stringify({ hook_event_name: 'Stop', stop_hook_active: active }) });
  assert.equal(invoke(false).status, 0);
  writeFileSync(path.join(dir, 'src/app.mjs'), 'export const value = 2;\n');
  for (const active of [false, true]) {
    const result = invoke(active);
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.deepEqual(Object.keys(output), ['systemMessage']);
    assert.match(output.systemMessage, /src\/app\.mjs/);
    assert.match(output.systemMessage, /drift guard/);
  }
  const script = path.join(dir, 'scripts/spec-dev/check-spec-drift.mjs');
  const audit = spawnSync(process.execPath, [script, '--worktree'], { cwd: dir, env, encoding: 'utf8', input: '{"stop_hook_active":true}' });
  assert.equal(audit.status, 2, audit.stderr);
  run('git', ['add', 'src/app.mjs'], dir);
  const staged = spawnSync(process.execPath, [script, '--staged'], { cwd: dir, env, encoding: 'utf8' });
  assert.equal(staged.status, 1, staged.stderr);
});

test('reinstallation migrates the owned blocking Stop command and preserves custom hooks', t => {
  const dir = fixture(t);
  const file = path.join(dir, '.claude/settings.json');
  mkdirSync(path.dirname(file), { recursive: true });
  const legacy = 'node scripts/spec-dev/check-spec-drift.mjs --worktree';
  const custom = { type: 'command', command: legacy + ' && echo custom', timeout: 42 };
  writeFileSync(file, JSON.stringify({ env: { CUSTOM: 'keep' }, hooks: { Stop: [{ hooks: [
    { type: 'command', command: legacy, timeout: 27 }, custom,
  ] }] } }));
  const install = () => run(process.execPath, [path.join(root, 'guardrail/install.mjs'), '--repo', dir, '--no-git-hook', '--no-ci'], dir);
  install();
  const first = readFileSync(file, 'utf8');
  install();
  assert.equal(readFileSync(file, 'utf8'), first);
  const settings = read(file);
  assert.deepEqual(settings.env, { CUSTOM: 'keep' });
  const commands = settings.hooks.Stop.flatMap(group => group.hooks);
  assert.equal(commands.length, 2);
  assert.deepEqual(commands[0], {
    type: 'command',
    command: 'node "$(git rev-parse --show-toplevel 2>/dev/null || pwd)/scripts/spec-dev/check-spec-drift.mjs" --worktree --warn-only',
    timeout: 27,
  });
  assert.deepEqual(commands[1], custom);
});

test('subdirectory session and symlinked event.cwd resolve hook commands, relative paths, and legacy upgrades', t => {
  const dir = fixture(t);
  writeFileSync(
    path.join(dir, '.spec-dev/demo/spec/demo-design.md'),
    '---\nspec_dev:\n  status: active\n  covers: [src/**]\n---\n# Demo\n',
  );
  run('git', ['add', '.spec-dev/demo/spec/demo-design.md'], dir);
  run('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'glob covers'], dir);

  // Pre-populate legacy bare-path hooks in both hosts + a custom compound command
  const claudeFile = path.join(dir, '.claude/settings.json');
  const codexFile = path.join(dir, '.codex/hooks.json');
  mkdirSync(path.dirname(claudeFile), { recursive: true });
  mkdirSync(path.dirname(codexFile), { recursive: true });
  const customStop = { type: 'command', command: 'node scripts/spec-dev/check-spec-drift.mjs --worktree && echo custom', timeout: 42 };
  writeFileSync(claudeFile, JSON.stringify({
    hooks: {
      PreToolUse: [
        { matcher: 'Edit|Write|NotebookEdit', hooks: [{ type: 'command', command: 'node scripts/spec-dev/check-spec-drift.mjs --hook', timeout: 19 }] },
      ],
      Stop: [{ hooks: [{ type: 'command', command: 'node scripts/spec-dev/check-spec-drift.mjs --worktree --warn-only', timeout: 21 }, customStop] }],
      SessionStart: [{ hooks: [{ type: 'command', command: 'node scripts/spec-dev/session-context.mjs', timeout: 13 }] }],
    },
  }));
  writeFileSync(codexFile, JSON.stringify({
    hooks: {
      PreToolUse: [{ matcher: '.*', hooks: [{ type: 'command', command: 'node scripts/spec-dev/check-spec-drift.mjs --hook', timeout: 18, statusMessage: 'custom status' }] }],
      SessionStart: [{ hooks: [{ type: 'command', command: 'node scripts/spec-dev/session-context.mjs', timeout: 12 }] }],
    },
  }));

  run(process.execPath, [path.join(root, 'guardrail/install.mjs'), '--repo', dir, '--no-git-hook', '--no-ci'], dir);
  const claudeHooks = read(claudeFile).hooks;
  const codexHooks = read(codexFile).hooks;
  const rootPrefix = 'node "$(git rev-parse --show-toplevel 2>/dev/null || pwd)/scripts/spec-dev/';
  assert.equal(claudeHooks.PreToolUse[0].matcher, 'Edit|Write|MultiEdit|NotebookEdit', 'legacy PreToolUse matcher must upgrade to include MultiEdit');
  assert.deepEqual(claudeHooks.PreToolUse[0].hooks, [{ type: 'command', command: `${rootPrefix}check-spec-drift.mjs" --hook`, timeout: 19 }]);
  assert.deepEqual(claudeHooks.Stop[0].hooks, [
    { type: 'command', command: `${rootPrefix}check-spec-drift.mjs" --worktree --warn-only`, timeout: 21 },
    customStop,
  ]);
  assert.deepEqual(claudeHooks.SessionStart[0].hooks, [{ type: 'command', command: `${rootPrefix}session-context.mjs"`, timeout: 13 }]);
  assert.deepEqual(codexHooks.PreToolUse[0].hooks, [{ type: 'command', command: `${rootPrefix}check-spec-drift.mjs" --hook`, timeout: 18, statusMessage: 'custom status' }]);
  assert.deepEqual(codexHooks.SessionStart[0].hooks, [{ type: 'command', command: `${rootPrefix}session-context.mjs"`, timeout: 12 }]);

  // Fresh template has MultiEdit in Claude PreToolUse matcher
  const claudeTpl = read(path.join(root, 'guardrail/templates/claude-settings.json'));
  assert.match(claudeTpl.hooks.PreToolUse[0].matcher, /\bMultiEdit\b/);

  // Run hooks from subdirectory packages/sub
  const sub = path.join(dir, 'packages/sub');
  mkdirSync(sub, { recursive: true });
  const preToolCmd = claudeHooks.PreToolUse[0].hooks[0].command;
  const stopCmd = claudeHooks.Stop[0].hooks[0].command;
  const sessionCmd = claudeHooks.SessionStart[0].hooks[0].command;

  const subEdit = spawnSync(preToolCmd, {
    shell: true, cwd: sub, env, encoding: 'utf8',
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: '../../src/app.mjs' } }),
  });
  assert.equal(subEdit.status, 2, `PreToolUse from subdirectory should block: ${subEdit.stderr}`);

  const subSession = run(sessionCmd, [], sub, { shell: true, input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup' }) });
  assert.match(contextOutput(subSession, 'SessionStart'), /1 spec\(s\): 1 active/);

  // Process cwd outside repo, event.cwd pointing via symlink to packages/sub, for both existing and new files
  const linkParent = mkdtempSync(path.join(os.tmpdir(), 'spec-dev-link-'));
  t.after(() => rmSync(linkParent, { recursive: true, force: true }));
  const linkedRepo = path.join(linkParent, 'linked-repo');
  symlinkSync(dir, linkedRepo);
  const linkedSub = path.join(linkedRepo, 'packages/sub');
  const script = path.join(dir, 'scripts/spec-dev/check-spec-drift.mjs');
  for (const target of ['../../src/app.mjs', '../../src/brand-new.mjs']) {
    const res = spawnSync(process.execPath, [script, '--hook'], {
      cwd: linkParent, env, encoding: 'utf8',
      input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: linkedSub, tool_name: 'Write', tool_input: { file_path: target } }),
    });
    assert.equal(res.status, 2, `event.cwd via symlink should block ${target}: ${res.stderr}`);
  }

  writeFileSync(path.join(dir, 'src/app.mjs'), 'export const value = 9;\n');
  const subStop = spawnSync(stopCmd, { shell: true, cwd: sub, env, encoding: 'utf8', input: JSON.stringify({ hook_event_name: 'Stop' }) });
  assert.equal(subStop.status, 0, subStop.stderr);
  assert.match(JSON.parse(subStop.stdout).systemMessage, /src\/app\.mjs/);
});

test('reinstallation removes legacy model-context hooks and scripts while preserving custom hooks', t => {
  const dir = fixture(t);
  const claudeFile = path.join(dir, '.claude/settings.json');
  const codexFile = path.join(dir, '.codex/hooks.json');
  const scriptsDir = path.join(dir, 'scripts/spec-dev');
  mkdirSync(path.dirname(claudeFile), { recursive: true });
  mkdirSync(path.dirname(codexFile), { recursive: true });
  mkdirSync(scriptsDir, { recursive: true });
  writeFileSync(path.join(scriptsDir, 'model-context.mjs'), '// legacy\n');
  writeFileSync(path.join(scriptsDir, 'model-collaboration.md'), '# legacy\n');
  const legacyClaude = 'node "$(git rev-parse --show-toplevel 2>/dev/null || pwd)/scripts/spec-dev/model-context.mjs" --host claude';
  const legacyCodex = 'node "$(git rev-parse --show-toplevel 2>/dev/null || pwd)/scripts/spec-dev/model-context.mjs" --host codex';
  const customHook = { type: 'command', command: 'echo custom-user-hook' };
  const nonCommandHook = { type: 'prompt', prompt: 'custom non-command hook' };
  writeFileSync(claudeFile, JSON.stringify({
    hooks: {
      SessionStart: [{ hooks: [{ type: 'command', command: legacyClaude, timeout: 10 }, customHook, nonCommandHook] }],
      UserPromptSubmit: [{ hooks: [{ type: 'command', command: legacyClaude, timeout: 10 }] }],
      SubagentStart: [{ hooks: [{ type: 'command', command: legacyClaude, timeout: 10 }] }],
      PostModelSwitch: [{ hooks: [{ type: 'command', command: legacyClaude, timeout: 10 }] }],
    },
  }));
  writeFileSync(codexFile, JSON.stringify({
    hooks: {
      SessionStart: [{ hooks: [{ type: 'command', command: legacyCodex, timeout: 10 }] }],
      UserPromptSubmit: [{ hooks: [{ type: 'command', command: legacyCodex, timeout: 10 }, customHook] }],
      SubagentStart: [{ hooks: [{ type: 'command', command: legacyCodex, timeout: 10 }] }],
    },
  }));
  run(process.execPath, [path.join(root, 'guardrail/install.mjs'), '--repo', dir, '--no-git-hook', '--no-ci'], dir);
  assert.ok(!existsSync(path.join(scriptsDir, 'model-context.mjs')), 'legacy model-context.mjs must be removed');
  assert.ok(!existsSync(path.join(scriptsDir, 'model-collaboration.md')), 'legacy model-collaboration.md must be removed');
  const claude = read(claudeFile).hooks;
  const codex = read(codexFile).hooks;
  assert.doesNotMatch(JSON.stringify(claude), /model-context\.mjs/);
  assert.doesNotMatch(JSON.stringify(codex), /model-context\.mjs/);
  assert.equal(claude.UserPromptSubmit, undefined, 'empty legacy UserPromptSubmit key must be removed');
  assert.equal(claude.SubagentStart, undefined, 'empty legacy SubagentStart key must be removed');
  assert.equal(claude.PostModelSwitch, undefined, 'empty legacy PostModelSwitch key must be removed');
  const claudeSessionHooks = claude.SessionStart.flatMap(g => g.hooks);
  assert.ok(claudeSessionHooks.some(h => h.command === customHook.command), 'custom command hook preserved');
  assert.ok(claudeSessionHooks.some(h => h.type === 'prompt' && h.prompt === nonCommandHook.prompt), 'non-command hook preserved');
  assert.equal(codex.SubagentStart, undefined, 'empty legacy Codex SubagentStart key must be removed');
  assert.deepEqual(codex.UserPromptSubmit.flatMap(g => g.hooks), [customHook], 'Codex custom UserPromptSubmit hook preserved');
});

test('advisory audit reports diagnostic exceptions as one visible nonblocking message', t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'spec-dev-advisory-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = path.join(root, 'guardrail/check-spec-drift.mjs');
  const result = spawnSync(process.execPath, [script, '--worktree', '--warn-only'], { cwd: dir, env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(Object.keys(JSON.parse(result.stdout)), ['systemMessage']);
  assert.match(JSON.parse(result.stdout).systemMessage, /执行异常/);
});

test('Codex apply_patch checks added, updated, deleted and moved paths before editing', t => {
  const dir = fixture(t);
  run(process.execPath, [path.join(root, 'guardrail/install.mjs'), '--repo', dir, '--no-git-hook', '--no-ci'], dir);
  const command = read(path.join(dir, '.codex/hooks.json')).hooks.PreToolUse[0].hooks[0].command;
  const patches = [
    '*** Add File: src/app.mjs\n+new',
    '*** Update File: src/app.mjs\n@@\n-old\n+new',
    '*** Delete File: src/app.mjs',
    '*** Update File: README.md\n*** Move to: src/app.mjs\n@@\n-old\n+new',
    `*** Update File: ${path.join(dir, 'src/app.mjs')}\n@@\n-old\n+new`,
  ];
  const invoke = patch => spawnSync(command, { shell: true, cwd: dir, env, encoding: 'utf8', input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'apply_patch', tool_input: { command: `*** Begin Patch\n${patch}\n*** End Patch` } }) });
  for (const patch of patches) {
    const result = invoke(patch);
    assert.equal(result.status, 2, `unreviewed patch escaped guard: ${patch}\n${result.stderr}`);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /src\/app\.mjs/);
  }
  assert.equal(invoke('*** Update File: README.md\n@@\n-old\n+new').status, 0);
  const spec = path.join(dir, '.spec-dev/demo/spec/demo-design.md');
  writeFileSync(spec, readFileSync(spec, 'utf8') + '\nUpdated contract\n');
  assert.equal(invoke(patches[1]).status, 0, 'a synchronized spec must release the same patch');
});
