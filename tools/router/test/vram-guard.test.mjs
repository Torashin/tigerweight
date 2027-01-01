import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadGuardConfig } from '../guard-config.mjs';
import { createVramGuard } from '../vram-guard.mjs';

const user = text => ({ type: 'message', role: 'user', content: [{ type: 'input_text', text }] });
const turnHeaders = { 'x-codex-turn-metadata': JSON.stringify({ request_kind: 'turn', thread_source: 'user', thread_id: 't' }) };

function fakeSampler(samples) {
  return () => ({
    next: async () => samples.shift() ?? null,
    latest: () => ({ engineDedicatedMiB: 11670, engineSharedMiB: 6086, adapterDedicatedMiB: 14747, adapterSharedMiB: 6463, othersMiB: 3078 }),
    stop: () => {},
  });
}

function setup(env, { samples = [], fetchFn, trim } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'vram-guard-'));
  const profilesDir = path.join(dir, 'profiles');
  mkdirSync(profilesDir);
  const source = path.join(dir, 'coding-qwen4.json');
  writeFileSync(source, JSON.stringify({ exe: 'x', tokenizer: 't', args: ['--vram-reserve', '5632'] }));
  writeFileSync(path.join(profilesDir, 'coding-qwen4.json'), JSON.stringify({ id: 'coding-qwen4', source_config: source }));
  const state = { active: 'coding-qwen4', loaded: true, idle: true, locked: false, restarts: [], unloads: 0, logs: [], strata: [], fetches: [] };
  const guard = createVramGuard({
    cfg: loadGuardConfig({ ROUTER_RELOAD_IDLE_MS: '10', ...env }),
    upstream: 'http://engine',
    profilesDir,
    sizedDir: path.join(dir, 'sized'),
    startSampler: fakeSampler(samples),
    ...(trim && { trim }),
    fetchFn: fetchFn ?? (async (url, init) => {
      if (url.endsWith('/health')) {
        if (state.loaded === null) throw new Error('connection refused');
        return new Response(JSON.stringify({ loaded: state.loaded }));
      }
      state.fetches.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ usage: { input_tokens: 5000, input_tokens_details: { cached_tokens: 0 } } }));
    }),
    router: {
      isIdle: () => state.idle && !state.locked,
      lock: () => { state.locked = true; },
      unlock: () => { state.locked = false; },
      activeProfile: () => state.active,
      modelOf: profile => (profile === 'coding-qwen4' ? 'qwen4-35b-a3b-compact' : null),
      restart: async profile => { state.restarts.push(profile); },
      unload: async () => { state.unloads += 1; state.active = null; },
      strata: async args => { state.strata.push(args); writeFileSync(path.join(profilesDir, `${args[2]}.json`), '{}'); },
      log: async message => { state.logs.push(message); },
    },
  });
  return { guard, state, dir };
}

const stats = (decodeTokS, extra = {}) => ({ decodeTokS, outputTokens: 300, inputTokens: 5000, cachedTokens: 4000, output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'ok' }] }], ...extra });
const answer = (guard, s, payload = { model: 'qwen4-35b-a3b-compact', input: [user('hello')], stream: true }) =>
  guard.afterResponse({ profile: 'coding-qwen4', api: 'responses', path: '/v1/responses', headers: turnHeaders, payload, kind: 'turn', stats: s });

test('size at load: the second sample after the stop sizes the profile, the derived copy is started and logged', async () => {
  const samples = [{ othersMiB: 9999 }, { othersMiB: 3660, adapterDedicatedMiB: 3660, engineDedicatedMiB: 0 }];
  const { guard, state, dir } = setup({ ROUTER_VRAM_SIZE_AT_LOAD: '1' }, { samples });
  assert.equal(await guard.runtimeFor('coding-qwen4'), 'coding-qwen4-sized');
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'sized', 'coding-qwen4.json'), 'utf8')).args[1], '5696');
  assert.equal(state.strata[0][2], 'coding-qwen4-sized');
  assert.match(state.logs.at(-1), /size-at-load coding-qwen4: other programs 3660 MiB .* lite --vram-reserve 5632 -> 5696 .* starting coding-qwen4-sized/);
  assert.deepEqual(guard.runtimeNames(['a']), ['a', 'a-sized']);
  assert.equal(await guard.runtimeFor('coding-qwen4'), 'coding-qwen4', 'no sample: the profile as it is');
  samples.push({ othersMiB: 1 }, { othersMiB: 1 });
  assert.equal(await guard.runtimeFor('missing'), 'missing', 'an unreadable profile is started as it is');
  assert.match(state.logs.at(-1), /size-at-load missing failed/);
});

test('trim at load: runs before each start and logs the RAM it freed; a failed trim still starts the model', async () => {
  let calls = 0;
  const results = [{ trimmed: 216, available_gib_before: 7.4, available_gib_after: 13.1 }, new Error('powershell missing')];
  const trim = async () => { calls += 1; const r = results.shift(); if (r instanceof Error) throw r; return r; };
  const { guard, state } = setup({ ROUTER_TRIM_RAM_AT_LOAD: '1' }, { trim });
  assert.equal(await guard.runtimeFor('coding-qwen4'), 'coding-qwen4');
  assert.match(state.logs.at(-1), /trim-ram coding-qwen4: 216 programs trimmed; RAM available 7.4 -> 13.1 GiB/);
  assert.equal(await guard.runtimeFor('coding-qwen4'), 'coding-qwen4');
  assert.match(state.logs.at(-1), /trim-ram coding-qwen4 failed, starting anyway: powershell missing/);
  assert.equal(calls, 2);
});

test('with sizing off the profile is started as it is and only the plain names are stopped', async () => {
  const { guard } = setup({ ROUTER_CHAT_COMMANDS: '1' });
  assert.equal(await guard.runtimeFor('coding-qwen4'), 'coding-qwen4');
  assert.deepEqual(guard.runtimeNames(['a']), ['a']);
  assert.equal(guard.observer('responses', true) !== null, true, '/status needs decode figures');
});

test('spill reload: two slow answers restart the profile after the idle grace, then rewarm replays the last turn', async () => {
  const { guard, state } = setup({ ROUTER_VRAM_SPILL_RELOAD: '1', ROUTER_CACHE_REWARM: '1' });
  for (const rate of [60, 61, 59]) await answer(guard, stats(rate));
  await answer(guard, stats(14));
  await answer(guard, stats(14), { model: 'qwen4-35b-a3b-compact', input: [user('last one')], stream: true });
  assert.ok(state.logs.some(line => /spill detected: decode 14\.0/.test(line)));
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual(state.restarts, ['coding-qwen4']);
  assert.equal(state.fetches.length, 1);
  assert.equal(state.fetches[0].max_output_tokens, 1);
  assert.equal(state.fetches[0].input[0].content[0].text, 'last one');
  assert.equal(state.fetches[0].input.at(-1).role, 'assistant');
  assert.equal(state.locked, false);
  await answer(guard, stats(60, { cachedTokens: 4990 }));
  assert.ok(state.logs.some(line => /rewarm check coding-qwen4: next request input_tokens=5000 cached_tokens=4990/.test(line)));
});

test('compaction and title requests are not kept for rewarm', async () => {
  const { guard, state } = setup({ ROUTER_CACHE_REWARM: '1', ROUTER_CHAT_COMMANDS: '1' });
  await guard.afterResponse({ profile: 'coding-qwen4', api: 'responses', path: '/v1/responses', headers: {}, payload: { input: [] }, kind: 'compaction', stats: stats(60) });
  const reply = await guard.runCommand('/reload');
  assert.match(reply, /Reloaded qwen4-35b-a3b-compact in .* s\. Rewarm: skipped \(no earlier request\)\./);
  assert.equal(state.fetches.length, 0);
});

test('/reload waits for idle, restarts and rewarms; /status and /unload answer from router state', async () => {
  const { guard, state } = setup({ ROUTER_CHAT_COMMANDS: '1', ROUTER_CACHE_REWARM: '1' });
  assert.equal(guard.command('responses', { input: [user('/status')] }, turnHeaders), '/status');
  await answer(guard, stats(60));
  state.idle = false;
  const reload = guard.runCommand('/reload');
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(state.restarts, [], 'a request is still in flight');
  state.idle = true;
  guard.onIdle();
  assert.match(await reload, /Reloaded qwen4-35b-a3b-compact in [\d.]+ s\. Rewarm: read 5000 tokens/);
  assert.equal(state.fetches.length, 1);
  const status = await guard.runCommand('/status');
  assert.match(status, /Loaded: qwen4-35b-a3b-compact/);
  assert.match(status, /Last reload: .*\(\/reload\) ok/);
  assert.match(await guard.runCommand('/unload'), /Unloaded qwen4-35b-a3b-compact/);
  assert.equal(state.unloads, 1);
  assert.match(await guard.runCommand('/reload'), /No model is loaded/);
  assert.match(await guard.runCommand('/unload'), /No model is loaded/);
});

test('/status says when the selected model is no longer in memory, or its server is gone', async () => {
  const { guard, state } = setup({ ROUTER_CHAT_COMMANDS: '1' });
  assert.match(await guard.runCommand('/status'), /Loaded: qwen4-35b-a3b-compact \(profile coding-qwen4\)/);
  state.loaded = false;
  assert.match(await guard.runCommand('/status'), /Loaded: none\. qwen4-35b-a3b-compact .* is selected and loads on the next request/);
  state.loaded = null;
  assert.match(await guard.runCommand('/status'), /Loaded: unknown\. qwen4-35b-a3b-compact .* is selected, but/);
  state.active = null;
  assert.match(await guard.runCommand('/status'), /Loaded: none\n/);
});

test('without ROUTER_CHAT_COMMANDS a /status message goes to the model', () => {
  const { guard } = setup({ ROUTER_VRAM_SPILL_RELOAD: '1' });
  assert.equal(guard.command('responses', { input: [user('/status')] }, turnHeaders), null);
});
