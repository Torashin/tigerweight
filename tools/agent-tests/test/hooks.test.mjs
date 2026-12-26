import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { codexVersion, runTurn } from '../lib/codex.mjs';
import { copyWorkspaceFiles, hookOverrides, toml, trustOverride } from '../lib/hooks.mjs';
import { startMock } from './mock-responses.mjs';

const tmp = p => mkdtempSync(join(tmpdir(), p));
const kit = resolve(import.meta.dirname, '../examples/state-file');

test('toml renders JSON values as inline TOML', () => {
  assert.equal(toml([{ hooks: [{ type: 'command', command: 'node "a b.cjs" X', timeout: 10 }] }]),
    '[{"hooks" = [{"type" = "command", "command" = "node \\"a b.cjs\\" X", "timeout" = 10}]}]');
});

test('hookOverrides fills {{KIT}} with the folder of the hooks file', () => {
  const overrides = hookOverrides(join(kit, 'hooks.json'));
  assert.deepEqual(overrides.map(o => o.split('=')[0]), ['hooks.SessionStart', 'hooks.UserPromptSubmit', 'hooks.PostToolUse', 'hooks.Stop']);
  assert.ok(overrides.every(o => !o.includes('{{KIT}}') && o.includes(kit.replaceAll('\\', '/') + '/state-hook.cjs')));
});

test('copyWorkspaceFiles puts the kit AGENTS.md in the workspace', () => {
  const ws = tmp('ws-');
  copyWorkspaceFiles(join(kit, 'workspace'), ws);
  assert.match(readFileSync(join(ws, 'AGENTS.md'), 'utf8'), /\.agent\/STATE\.md/);
});

const haveCodex = !!codexVersion();
test('state-file hooks through the real codex binary: log request, re-add STATE.md after compaction, Stop sends the model back',
  { skip: !haveCodex && 'codex not installed', timeout: 240000 }, async () => {
    const call = { name: 'exec_command', args: { cmd: 'echo hi', login: false, yield_time_ms: 300 } };
    let turnRequests = 0;
    const mock = await startMock(body => {
      if (!body.tools?.length) return { text: 'summary of the work', inputTokens: 5000 }; // compaction request
      return turnRequests++ < 2 ? { calls: [call], inputTokens: 5000 } : { text: 'done', inputTokens: 5000 };
    });

    const home = tmp('codexhome-');
    writeFileSync(join(home, 'config.toml'), `model = "mock-model"\nmodel_provider = "mock"\n[model_providers.mock]\nname = "mock"\nbase_url = "${mock.url}"\nwire_api = "responses"\nrequires_openai_auth = false\nrequest_max_retries = 0\nstream_max_retries = 0\n`);
    const ws = tmp('ws-');
    mkdirSync(join(ws, '.agent'));
    writeFileSync(join(ws, '.agent', 'STATE.md'), 'GOAL: marker-goal-7\n');
    utimesSync(join(ws, '.agent', 'STATE.md'), new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    process.env.STATE_HOOK_MIN_TOOLS = '2';
    try {
      const overrides = hookOverrides(join(kit, 'hooks.json'));
      overrides.push(await trustOverride(overrides));
      const cfg = { model: 'mock-model', home, contextWindow: 8000, compactLimit: 3000, sandbox: 'danger-full-access', overrides };
      await runTurn(cfg, { prompt: 'please do the thing', ws, timeoutMs: 90_000 });
      assert.match(readFileSync(join(ws, '.agent', 'REQUESTS.log'), 'utf8'), /please do the thing/);
      const texts = mock.requests.map(r => JSON.stringify(r.input));
      const withState = texts.map(t => t.includes('Saved task state') && t.includes('marker-goal-7'));
      assert.ok(withState[0], 'startup adds STATE.md');
      const compacted = texts.findIndex(t => t.includes('CONTEXT CHECKPOINT') || t.includes('handoff summary'));
      assert.ok(compacted >= 0, 'the low limit forces a compaction request');
      assert.ok(texts.length > compacted + 1 && withState.at(-1), 'after compaction the next request carries STATE.md again');
      assert.ok(texts.at(-1).includes('Before finishing, write .agent/STATE.md'), `Stop hook sent the model back to update STATE.md (${texts.length} requests; turn file ${readFileSync(join(ws, '.agent', '.turn.json'), 'utf8')}; last input tail ${texts.at(-1).slice(-400)})`);
      assert.ok(existsSync(join(ws, '.agent', '.turn.json')));
    } finally {
      delete process.env.STATE_HOOK_MIN_TOOLS;
      await mock.close();
    }
  });
