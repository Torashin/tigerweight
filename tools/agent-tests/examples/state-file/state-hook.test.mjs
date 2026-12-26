import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const script = join(import.meta.dirname, 'state-hook.cjs');
const ws = () => mkdtempSync(join(tmpdir(), 'state-ws-'));
const run = (event, input, env = {}) => {
  const r = spawnSync(process.execPath, [script, event], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, ...env } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout) : null;
};

test('UserPromptSubmit keeps every message word for word', () => {
  const cwd = ws();
  assert.equal(run('UserPromptSubmit', { cwd, prompt: 'first: budget 900' }), null);
  run('UserPromptSubmit', { cwd, prompt: 'second:\nbudget is now 540' });
  const log = readFileSync(join(cwd, '.agent', 'REQUESTS.log'), 'utf8');
  assert.ok(log.includes('first: budget 900') && log.includes('second:\nbudget is now 540'));
});

test('SessionStart adds STATE.md and the last 5 requests, nothing when both are missing', () => {
  const cwd = ws();
  assert.equal(run('SessionStart', { cwd, source: 'compact' }), null);
  for (let i = 1; i <= 7; i += 1) run('UserPromptSubmit', { cwd, prompt: `request number ${i}` });
  writeFileSync(join(cwd, '.agent', 'STATE.md'), 'GOAL: plan the trip\nNEXT: book hotel\n');
  const out = run('SessionStart', { cwd, source: 'compact' });
  assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart');
  const text = out.hookSpecificOutput.additionalContext;
  assert.ok(text.includes('GOAL: plan the trip') && text.includes('after compact'));
  assert.ok(text.includes('request number 7') && text.includes('request number 3'));
  assert.ok(!text.includes('request number 2'), 'only the last 5');
});

test('SessionStart caps a long STATE.md', () => {
  const cwd = ws();
  mkdirSync(join(cwd, '.agent'));
  writeFileSync(join(cwd, '.agent', 'STATE.md'), 'x'.repeat(20000));
  const text = run('SessionStart', { cwd, source: 'resume' }).hookSpecificOutput.additionalContext;
  assert.ok(text.length < 3600);
});

test('Stop blocks once when a busy turn left STATE.md untouched', () => {
  const cwd = ws();
  const env = { STATE_HOOK_MIN_TOOLS: '3' };
  run('UserPromptSubmit', { cwd, prompt: 'work' }, env);
  for (let i = 0; i < 2; i += 1) run('PostToolUse', { cwd }, env);
  assert.equal(run('Stop', { cwd, stop_hook_active: false }, env), null, 'below the tool threshold');
  run('PostToolUse', { cwd }, env);
  const out = run('Stop', { cwd, stop_hook_active: false }, env);
  assert.equal(out.decision, 'block');
  assert.match(out.reason, /\.agent\/STATE\.md/);
  assert.equal(run('Stop', { cwd, stop_hook_active: true }, env), null, 'never twice in a row');
  writeFileSync(join(cwd, '.agent', 'STATE.md'), 'GOAL: x\n');
  assert.equal(run('Stop', { cwd, stop_hook_active: false }, env), null, 'STATE.md written during the turn');
  utimesSync(join(cwd, '.agent', 'STATE.md'), new Date(Date.now() - 120_000), new Date(Date.now() - 120_000));
  assert.equal(run('Stop', { cwd, stop_hook_active: false }, env).decision, 'block', 'STATE.md older than the turn');
});

test('bad input exits 0 with no output', () => {
  const r = spawnSync(process.execPath, [script, 'Stop'], { input: 'not json', encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});
