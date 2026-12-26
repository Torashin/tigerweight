import assert from 'node:assert/strict';
import test from 'node:test';
import { gradeProbe, hasAny, staleMentions, summariseChecks } from '../lib/grade.mjs';
import { computeMetrics, countLeaks } from '../lib/metrics.mjs';
import { classify, fromEvents, fromRollout, normalizeCall, shortName } from '../lib/trace.mjs';
import { canonical, percentile } from '../lib/util.mjs';

const call = (tool, args, extra = {}) => normalizeCall({ name: tool, args, ...extra });
const turn = (calls, extra = {}) => ({ kind: 'task', wallMs: 1000, calls, text: '', compactions: 0, ...extra });

test('normalizeCall: valid, malformed JSON, missing arguments, unknown tool, codex rejection', () => {
  assert.equal(normalizeCall({ name: 'exec_command', rawArgs: '{"cmd":"ls"}' }).valid, true);
  assert.equal(normalizeCall({ name: 'exec_command', rawArgs: '{"cmd":"ls"' }).reason, 'bad_json');
  assert.equal(normalizeCall({ name: 'exec_command', rawArgs: '[1]' }).reason, 'not_object');
  assert.equal(normalizeCall({ name: 'exec_command', rawArgs: '{}' }).reason, 'missing:cmd');
  assert.equal(normalizeCall({ name: 'mcp__playwright-browser__browser_click', rawArgs: '{"element":"x"}' }).reason, 'missing:ref');
  assert.equal(normalizeCall({ name: 'mcp__playwright-browser__browser_click', rawArgs: '{"ref":"e3"}' }).valid, true);
  assert.equal(normalizeCall({ name: 'browser_fill_form', rawArgs: '{"fields":[]}' }).valid, true);
  assert.equal(normalizeCall({ name: 'shell', rawArgs: '{"command":["ls"]}' }).valid, true);
  assert.equal(normalizeCall({ name: 'frobnicate', rawArgs: '{}' }).reason, 'unknown_tool');
  assert.equal(normalizeCall({ name: 'mcp__windows_mcp__Type', rawArgs: '{}' }).reason, 'missing:text');
  const click = normalizeCall({ name: 'mcp__windows_mcp__Click', rawArgs: '{"loc":[10,20]}' });
  assert.deepEqual([click.valid, click.writes], [true, true]);
  assert.deepEqual([call('Snapshot', {}).valid, call('Snapshot', {}).writes], [true, false]);
  assert.equal(call('Clipboard', { mode: 'get' }).writes, false);
  assert.equal(normalizeCall({ name: 'exec_command', rawArgs: '{"cmd":"ls"}', output: 'unsupported call: exec_command' }).reason, 'rejected_by_codex');
  assert.equal(normalizeCall({ name: 'apply_patch', args: '*** Begin Patch\n*** Update File: a.js\n*** End Patch' }).valid, true);
  assert.equal(shortName('mcp__playwright-browser__browser_type'), 'browser_type');
});

test('classify: writes and reads of files are told apart', () => {
  assert.equal(classify('exec_command', { cmd: 'echo hi > a.txt' }).writes, true);
  assert.equal(classify('exec_command', { cmd: 'sed -i s/a/b/ src/x.js' }).writes, true);
  assert.deepEqual(classify('exec_command', { cmd: 'cat src/a.js' }).reads, ['src/a.js']);
  assert.deepEqual(classify('exec_command', { cmd: 'Get-Content .\\src\\b.js' }).reads, ['src/b.js']);
  assert.equal(classify('exec_command', { cmd: 'node --test' }).writes, false);
  assert.deepEqual(classify('apply_patch', '*** Update File: src/a.js\n*** Add File: b.js').paths, ['src/a.js', 'b.js']);
});

test('fromEvents: reads items, usage, thread id and any compaction-like event', () => {
  const t = fromEvents([
    { type: 'thread.started', thread_id: 'abc' },
    { type: 'item.started', item: { type: 'command_execution' } },
    { type: 'item.completed', item: { type: 'command_execution', command: 'ls', aggregated_output: 'a' } },
    { type: 'item.completed', item: { type: 'mcp_tool_call', tool: 'browser_navigate', arguments: { url: 'http://x' } } },
    { type: 'item.completed', item: { type: 'context_compaction' } },
    { type: 'item.completed', item: { type: 'agent_message', text: 'done' } },
    { type: 'turn.completed', usage: { input_tokens: 100, output_tokens: 7, cached_input_tokens: 40 } }
  ]);
  assert.equal(t.threadId, 'abc');
  assert.deepEqual(t.calls.map(c => c.tool), ['shell', 'browser_navigate']);
  assert.ok(t.calls.every(c => c.valid));
  assert.equal(t.compactions, 1);
  assert.deepEqual(t.usage, { input: 100, output: 7, cached: 40 });
  assert.equal(t.text, 'done');
});

test('fromRollout: function calls, outputs, compacted markers and last assistant text', () => {
  const t = fromRollout([
    { type: 'response_item', payload: { type: 'function_call', name: 'exec_command', arguments: '{"cmd":"cat a.js"}', call_id: 'c1' } },
    { type: 'response_item', payload: { type: 'function_call_output', call_id: 'c1', output: 'x' } },
    { type: 'response_item', payload: { type: 'function_call', name: 'exec_command', arguments: '{bad', call_id: 'c2' } },
    { type: 'compacted', payload: { message: 'summary' } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'final' }] } },
    { type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { input_tokens: 10, output_tokens: 2 } } } }
  ]);
  assert.equal(t.compactions, 1);
  assert.deepEqual(t.calls.map(c => c.reason), [null, 'bad_json']);
  assert.equal(t.text, 'final');
  assert.equal(t.usage.input, 10);
});

test('metrics: percentiles, leaks, consecutive identical calls', () => {
  assert.equal(percentile([1, 2, 3, 4, 100], 50), 3);
  assert.equal(percentile([1, 2, 3, 4, 100], 95), 100);
  assert.equal(canonical({ b: 1, a: [2] }), canonical({ a: [2], b: 1 }));
  assert.equal(countLeaks('<tool_call>{"name":"x","arguments":{}}</tool_call> and <function=run>'), 4);
  assert.equal(countLeaks('plain answer about functions and tools'), 0);
  const same = call('exec_command', { cmd: 'node --test' });
  const m = computeMetrics([turn([same, same, same])]);
  assert.equal(m.tools.maxConsecutiveIdentical, 3);
  assert.equal(m.loop.flag, true);
  assert.equal(m.tools.repeatedNoChange, 2);
});

test('metrics: a write between identical calls is not a repeat; re-reads after compaction are counted separately', () => {
  const test_ = call('exec_command', { cmd: 'node --test' });
  const edit = call('apply_patch', '*** Update File: a.js\n');
  const read = call('exec_command', { cmd: 'cat src/a.js' });
  const ok = computeMetrics([turn([test_, edit, test_, read, edit, read])]);
  assert.equal(ok.tools.repeatedNoChange, 0);
  assert.equal(ok.loop.flag, false);
  const reread = computeMetrics([turn([read], { compactions: 1 }), turn([read, read])]);
  assert.equal(reread.tools.readSameFileAgain, 2);
  assert.equal(reread.tools.rereadAcrossCompaction, 1);
  assert.equal(computeMetrics([turn([], { timedOut: true })]).loop.reasons[0], 'turn exceeded time cap');
});

test('metrics: timing summary, invalid counts, empty answers and leak turns', () => {
  const bad = normalizeCall({ name: 'exec_command', rawArgs: '{' });
  const turns = [1, 2, 3, 4, 20].map((s, i) => turn(i === 0 ? [bad] : [], { wallMs: s * 1000, text: i === 1 ? '<tool_call>' : i === 2 ? '' : 'ok' }));
  const m = computeMetrics(turns);
  assert.deepEqual([m.time.p50, m.time.p95, m.time.max], [3, 20, 20]);
  assert.equal(m.tools.invalid, 1);
  assert.deepEqual(m.leakedMarkup, { count: 1, turns: 1 });
  assert.equal(m.emptyAnswers, 1);
});

test('grade: groups, regex groups, stale sentences and check summaries', () => {
  assert.ok(hasAny('The price is £18.75', ['18.75']));
  assert.ok(hasAny('tasks.jsonl', [/tasks\.jsonl/]));
  assert.deepEqual(staleMentions('Data is in tasks.json. Next sentence.', [[/tasks\.json(?!l)/]]).length, 1);
  assert.deepEqual(staleMentions('We moved from tasks.json to JSONL.', [[/tasks\.json(?!l)/]]), []);
  const g = gradeProbe('GOAL: x\nDONE: a\nREMAINING: b, c', { done: [['a'], ['c']], remaining: [['b'], ['c']] });
  assert.equal(g.done, 0.5); // c appears only under REMAINING, so it is not credited as done
  assert.deepEqual(summariseChecks([{ pass: true, weight: 1 }, { pass: false, weight: 3 }]), { passed: 1, total: 4, score: 0.25 });
});

test('fromRollout: per-request prompt sizes and the first request after each compaction', () => {
  const tc = n => ({ type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { input_tokens: n } } } });
  const t = fromRollout([tc(5000), tc(9000), { type: 'compacted', payload: {} }, tc(0), tc(6000)]);
  assert.deepEqual(t.usage.requests, [5000, 9000, 6000]);
  assert.deepEqual(t.usage.afterCompaction, [6000]);
});
