import assert from 'node:assert/strict';
import test from 'node:test';
import { loadGuardConfig } from '../guard-config.mjs';
import { createSpillDetector } from '../spill-detector.mjs';
import { createReloadControl } from '../reload-control.mjs';
import { createStreamObserver } from '../stream-stats.mjs';

const cfg = loadGuardConfig({ ROUTER_VRAM_SPILL_RELOAD: '1' });

test('decode rule: two responses in a row under half the median of at least three earlier ones', () => {
  const d = createSpillDetector(cfg);
  assert.equal(d.onDecode('q', 14, 300), null, 'no history yet');
  const fresh = createSpillDetector(cfg);
  for (const rate of [60, 62, 58]) assert.equal(fresh.onDecode('q', rate, 300), null);
  assert.equal(fresh.onDecode('q', 14, 300), null, 'one slow response is not enough');
  assert.match(fresh.onDecode('q', 14.2, 300).reason, /decode 14\.2 tok\/s, below 0\.5 x median 59\.0/);
  assert.equal(fresh.onDecode('q', 13, 300), null, 'the run starts again after a report');
});

test('decode rule: a normal response breaks the run; short answers and other models do not count', () => {
  const d = createSpillDetector(cfg);
  for (const rate of [60, 62, 58]) d.onDecode('q', rate, 300);
  d.onDecode('q', 14, 300);
  d.onDecode('q', 59, 300);
  assert.equal(d.onDecode('q', 14, 300), null);
  assert.equal(d.onDecode('q', 14, 20), null, 'under 64 tokens is ignored');
  assert.equal(d.onDecode('inkling', 14, 300), null, 'another model has no history');
  assert.equal(d.median('q'), 58.5, 'slow responses stay in the history');
});

test('decode rule: a lasting slowdown becomes the new median instead of a reload loop', () => {
  const d = createSpillDetector(cfg);
  for (const rate of [60, 60, 60]) d.onDecode('q', rate, 300);
  const reports = [];
  for (let i = 0; i < 12; i += 1) if (d.onDecode('q', 20, 300)) reports.push(i);
  assert.ok(reports.length <= 2, `reports at ${reports}`);
  assert.equal(d.median('q'), 20);
});

const sample = (adapter, shared, pids = [7]) => ({ adapterDedicatedMiB: adapter, engineSharedMiB: shared, enginePids: pids });

test('vram rule: adapter near the limit and engine shared above its post-answer baseline, twice', () => {
  const d = createSpillDetector(cfg);
  assert.equal(d.onSample(sample(15800, 6000)), null, 'no baseline before the first answer');
  for (const rate of [60, 60, 60]) d.onDecode('q', rate, 300);
  assert.equal(d.onSample(sample(15000, 6000)), null, 'this sample sets the baseline');
  assert.equal(d.onSample(sample(15800, 6100)), null, 'shared up only 100 MiB');
  assert.equal(d.onSample(sample(15800, 6400)), null, 'first sample over both thresholds');
  assert.match(d.onSample(sample(15750, 6500)).reason, /adapter dedicated 15750 MiB near the 15900 MiB limit and engine shared up 500 MiB/);
  assert.equal(d.onSample(sample(15000, 6500)), null, 'not near the limit');
});

test('vram rule: a new engine process gets a new baseline; no engine means no signal', () => {
  const d = createSpillDetector(cfg);
  d.onDecode('q', 60, 300);
  d.onSample(sample(15000, 6000));
  assert.equal(d.onSample(sample(15800, 9000, [8])), null, 'new pid: baseline dropped');
  assert.equal(d.onSample(sample(15800, 9000, [8])), null, 'and not set until it answers');
  assert.equal(d.onSample(sample(15800, 9000, [])), null);
  d.reset();
  d.onDecode('q', 60, 300);
  d.onSample(sample(15000, 9000, [8]));
  d.onSample(sample(15800, 9300, [8]));
  assert.ok(d.onSample(sample(15800, 9300, [8])));
});

function fakeClock() {
  let t = 0;
  let timers = [];
  return {
    now: () => t,
    timers: {
      setTimeout: (fn, ms) => {
        const timer = { fn, at: t + ms };
        timers.push(timer);
        return timer;
      },
      clearTimeout: timer => { timers = timers.filter(x => x !== timer); },
    },
    async advance(ms) {
      const end = t + ms;
      for (;;) {
        const due = timers.filter(x => x.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers = timers.filter(x => x !== due);
        t = due.at;
        due.fn();
        await new Promise(resolve => setImmediate(resolve));
      }
      t = end;
    },
  };
}

function harness(overrides = {}) {
  const clock = fakeClock();
  const state = { idle: true, locked: false, restarts: [], logs: [] };
  const control = createReloadControl({
    cfg: { ...cfg, idleGraceMs: 5000, minReloadGapMs: 600_000, ...overrides },
    isIdle: () => state.idle && !state.locked,
    lock: () => { state.locked = true; },
    unlock: () => { state.locked = false; },
    restart: async reason => { state.restarts.push(reason); },
    log: message => state.logs.push(message),
    now: clock.now,
    timers: clock.timers,
  });
  return { clock, state, control };
}

test('a spill reload waits for idle plus the grace, then restarts once', async () => {
  const { clock, state, control } = harness();
  state.idle = false;
  control.requestReload('decode slow');
  await clock.advance(60_000);
  assert.deepEqual(state.restarts, [], 'never while a request is in flight');
  state.idle = true;
  control.onIdle();
  await clock.advance(4_999);
  assert.deepEqual(state.restarts, []);
  await clock.advance(1);
  assert.deepEqual(state.restarts, ['spill: decode slow']);
  assert.equal(control.last().ok, true);
  assert.equal(control.pending(), null);
});

test('a request during the grace cancels it; the reload waits for the next idle moment', async () => {
  const { clock, state, control } = harness();
  control.requestReload('slow');
  await clock.advance(2_000);
  state.idle = false;
  control.onBusy();
  await clock.advance(10_000);
  assert.deepEqual(state.restarts, []);
  state.idle = true;
  control.onIdle();
  await clock.advance(5_000);
  assert.equal(state.restarts.length, 1);
});

test('automatic reloads are rate limited to one per gap', async () => {
  const { clock, state, control } = harness();
  control.requestReload('first');
  await clock.advance(5_000);
  control.requestReload('second');
  await clock.advance(60_000);
  assert.equal(state.restarts.length, 1);
  assert.ok(state.logs.some(line => /held by the rate limit/.test(line)));
  await clock.advance(600_000);
  assert.deepEqual(state.restarts, ['spill: first', 'spill: second']);
});

test('clearPending after a switch drops the wanted reload', async () => {
  const { clock, state, control } = harness();
  control.requestReload('slow');
  control.clearPending();
  await clock.advance(10_000);
  assert.deepEqual(state.restarts, []);
});

test('runNow (/reload) waits for idle, skips grace and rate limit, and reports a failure', async () => {
  const { clock, state, control } = harness();
  control.requestReload('auto');
  await clock.advance(5_000);
  state.idle = false;
  const done = control.runNow('/reload', async () => { throw new Error('engine did not start'); });
  await clock.advance(1);
  assert.equal(state.locked, false, 'still waiting for idle');
  state.idle = true;
  control.onIdle();
  const result = await done;
  assert.equal(result.ok, false);
  assert.equal(result.error, 'engine did not start');
  assert.equal(state.locked, false, 'unlocked after a failure');
});

// A Responses stream in Strata's format (serve/responses.py): typed events, timings on the final event.
const sse = events => events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const completed = {
  type: 'response.completed',
  response: {
    id: 'resp_1', status: 'completed',
    output: [{ type: 'reasoning', id: 'rs_1', content: [{ type: 'reasoning_text', text: 'think' }] },
      { type: 'message', id: 'msg_1', role: 'assistant', content: [{ type: 'output_text', text: 'Hi' }] }],
    usage: { input_tokens: 30229, input_tokens_details: { cached_tokens: 29000 }, output_tokens: 300, output_tokens_details: { reasoning_tokens: 250 } },
  },
  timings: { predicted_n: 300, predicted_ms: 4800, predicted_per_second: 62.5 },
};

test('Responses stream: engine timings give the decode rate; usage and output come from response.completed', () => {
  const o = createStreamObserver({ api: 'responses', stream: true });
  const text = sse([{ type: 'response.created', response: {} }, { type: 'response.output_text.delta', delta: 'Hi' }, completed]);
  o.push(Buffer.from(text.slice(0, 50)));
  o.push(Buffer.from(text.slice(50)));
  const s = o.finish();
  assert.equal(s.decodeTokS, 62.5);
  assert.equal(s.outputTokens, 300);
  assert.equal(s.inputTokens, 30229);
  assert.equal(s.cachedTokens, 29000);
  assert.equal(s.output.length, 2);
});

test('without timings the rate is output tokens over first-to-last output event time', () => {
  let t = 0;
  const o = createStreamObserver({ api: 'responses', stream: true, now: () => t });
  o.push(sse([{ type: 'response.reasoning_text.delta', delta: 'a' }]));
  t = 2000;
  o.push(sse([{ type: 'response.output_text.delta', delta: 'b' }, { ...completed, timings: undefined }]));
  assert.equal(o.finish().decodeTokS, 149.5);
});

test('chat stream: deltas build the assistant message with tool calls; usage and timings from the last chunk', () => {
  const o = createStreamObserver({ api: 'chat', stream: true });
  const chunk = (delta, extra = {}) => `data: ${JSON.stringify({ choices: [{ index: 0, delta }], ...extra })}\n\n`;
  o.push(chunk({ role: 'assistant', content: '' }) + chunk({ content: 'Hel' }) + chunk({ content: 'lo' }));
  o.push(chunk({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'get_weather', arguments: '{"ci' } }] }));
  o.push(chunk({ tool_calls: [{ index: 0, function: { arguments: 'ty":"Paris"}' } }] }));
  o.push(chunk({}, { usage: { prompt_tokens: 10, completion_tokens: 80, prompt_tokens_details: { cached_tokens: 4 } }, timings: { predicted_per_second: 41 } }));
  o.push('data: [DONE]\n\n');
  const s = o.finish();
  assert.equal(s.decodeTokS, 41);
  assert.equal(s.cachedTokens, 4);
  assert.deepEqual(s.output, { role: 'assistant', content: 'Hello', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_weather', arguments: '{"city":"Paris"}' } }] });
});

test('non-streaming bodies are read whole; a non-JSON body gives no figures', () => {
  const o = createStreamObserver({ api: 'responses', stream: false });
  o.push(JSON.stringify({ ...completed.response, timings: completed.timings }));
  assert.equal(o.finish().decodeTokS, 62.5);
  const bad = createStreamObserver({ api: 'chat', stream: false });
  bad.push('<html>');
  assert.deepEqual(bad.finish(), { decodeTokS: null, outputTokens: null, inputTokens: null, cachedTokens: null, output: null });
});
