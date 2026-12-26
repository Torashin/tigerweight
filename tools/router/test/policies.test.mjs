import assert from 'node:assert/strict';
import test from 'node:test';
import { detectLoop } from '../loop-breaker.mjs';
import { applyPolicies, loadPolicyConfig } from '../policies.mjs';
import { classifyRequest } from '../request-kind.mjs';

// Shapes follow a request captured from `codex exec` 0.177.4 against a mock server.
const meta = (extra = {}) => JSON.stringify({
  session_id: 's1', thread_id: 't1234567890', turn_id: 'u1', request_kind: 'turn', thread_source: 'user', ...extra,
});
const headers = (extra) => ({ 'x-codex-turn-metadata': meta(extra) });
const user = text => ({ type: 'message', role: 'user', content: [{ type: 'input_text', text }] });
const call = (id, name, args) => ({ type: 'function_call', call_id: id, name, arguments: JSON.stringify(args) });
const result = (id, output) => ({ type: 'function_call_output', call_id: id, output });
const tools = [{ type: 'function', name: 'exec_command' }];
const on = env => loadPolicyConfig(env);

function repeated(n, args = { cmd: 'cat a.txt' }, out = 'same') {
  const input = [user('go')];
  for (let i = 0; i < n; i += 1) input.push(call(`c${i}`, 'exec_command', args), result(`c${i}`, out));
  return input;
}

test('policies are all off by default', () => {
  const cfg = on({});
  assert.equal(cfg.enabled, false);
  const payload = { model: 'm', input: repeated(5), tools };
  const r = applyPolicies(payload, headers(), cfg, { activeModel: 'other' });
  assert.deepEqual(r.actions, []);
  assert.equal(r.payload, payload);
});

test('request kind comes from the turn metadata header, then from client_metadata', () => {
  assert.equal(classifyRequest(headers(), {}).kind, 'turn');
  assert.equal(classifyRequest(headers({ request_kind: 'compaction' }), {}).kind, 'compaction');
  assert.equal(classifyRequest(headers({ thread_source: 'thread_title' }), {}).kind, 'title');
  const body = { client_metadata: { 'x-codex-turn-metadata': meta({ request_kind: 'compaction' }) } };
  const viaBody = classifyRequest({}, body);
  assert.equal(viaBody.kind, 'compaction');
  assert.equal(viaBody.via, 'metadata');
  assert.equal(classifyRequest(headers(), {}).threadId, 't1234567890');
});

test('without metadata the body shape decides: no tools plus a title schema or a checkpoint prompt', () => {
  const title = { input: [user('Name this chat: fix the bug')], text: { format: { type: 'json_schema', schema: { properties: { title: { type: 'string' } } } } } };
  assert.equal(classifyRequest({}, title).kind, 'title');
  const compaction = { input: [user('work'), user('You are performing a CONTEXT CHECKPOINT COMPACTION. Create a handoff summary.')], tools: [] };
  assert.equal(classifyRequest({}, compaction).kind, 'compaction');
  assert.equal(classifyRequest({}, { ...compaction, tools }).kind, 'turn');
  assert.equal(classifyRequest({}, { input: [user('hello')], tools: [] }).kind, 'turn');
});

test('no-switch: title and compaction use the loaded model, turns keep theirs', () => {
  const cfg = on({ ROUTER_POLICY_NO_SWITCH_AUX: '1' });
  const payload = { model: 'qwen4', input: [user('x')] };
  const title = applyPolicies(payload, headers({ thread_source: 'thread_title' }), cfg, { activeModel: 'inkling' });
  assert.equal(title.payload.model, 'inkling');
  assert.equal(payload.model, 'qwen4', 'the original body is not mutated');
  assert.equal(applyPolicies(payload, headers({ request_kind: 'compaction' }), cfg, { activeModel: 'inkling' }).payload.model, 'inkling');
  assert.deepEqual(applyPolicies(payload, headers(), cfg, { activeModel: 'inkling' }).actions, []);
  assert.deepEqual(applyPolicies(payload, headers({ thread_source: 'thread_title' }), cfg, { activeModel: null }).actions, []);
  assert.deepEqual(applyPolicies(payload, headers({ thread_source: 'thread_title' }), cfg, { activeModel: 'qwen4' }).actions, []);
});

test('detectLoop needs the same call and the same result, three times in a row at the end', () => {
  assert.equal(detectLoop(repeated(2)), null);
  const loop = detectLoop(repeated(3));
  assert.equal(loop.count, 3);
  assert.equal(loop.name, 'exec_command');
  assert.equal(detectLoop(repeated(4)).count, 4);
  // key order in the arguments does not matter
  const input = [user('go'), call('a', 'f', { x: 1, y: 2 }), result('a', 'r'), call('b', 'f', { y: 2, x: 1 }), result('b', 'r'), call('c', 'f', { x: 1, y: 2 }), result('c', 'r')];
  assert.equal(detectLoop(input).count, 3);
  // a different result, a different call or a different argument ends the run
  const changed = repeated(3);
  changed[4] = result('c1', 'different');
  assert.equal(detectLoop(changed), null);
  const withOther = [...repeated(3), call('x', 'exec_command', { cmd: 'ls' }), result('x', 'files')];
  assert.equal(detectLoop(withOther), null);
  // a call without an output yet is not counted
  assert.equal(detectLoop([...repeated(2), call('p', 'exec_command', { cmd: 'cat a.txt' })]), null);
});

test('loop breaker appends one developer note at the end of a turn request and logs it', () => {
  const cfg = on({ ROUTER_POLICY_LOOP_BREAKER: '1' });
  const payload = { model: 'm', input: repeated(3), tools };
  const r = applyPolicies(payload, headers(), cfg, {});
  assert.equal(r.payload.input.length, payload.input.length + 1);
  const note = r.payload.input.at(-1);
  assert.equal(note.role, 'developer');
  assert.match(note.content[0].text, /already ran exec_command .*cat a\.txt.* 3 times.*Do not run it again/);
  assert.match(r.actions[0], /loop-breaker note: exec_command x3/);
  assert.equal(payload.input.length, repeated(3).length, 'the original body is not mutated');
  assert.equal(r.payload.tool_choice, undefined);
  assert.deepEqual(applyPolicies({ model: 'm', input: repeated(2), tools }, headers(), cfg, {}).actions, []);
  // compaction requests are never touched
  assert.deepEqual(applyPolicies({ model: 'm', input: repeated(3), tools: [] }, headers({ request_kind: 'compaction' }), cfg, {}).actions, []);
});

test('loop breaker threshold and the optional tool_choice=none escalation', () => {
  const cfg = on({ ROUTER_POLICY_LOOP_BREAKER: '1', ROUTER_LOOP_THRESHOLD: '2', ROUTER_LOOP_NO_TOOLS_AT: '4' });
  assert.equal(applyPolicies({ input: repeated(2), tools }, headers(), cfg, {}).payload.input.length, 6);
  assert.equal(applyPolicies({ input: repeated(3), tools }, headers(), cfg, {}).payload.tool_choice, undefined);
  assert.equal(applyPolicies({ input: repeated(4), tools }, headers(), cfg, {}).payload.tool_choice, 'none');
});

test('thinking budget: after a tool output lowers the budget, a user message does not', () => {
  const cfg = on({ ROUTER_POLICY_THINKING_BUDGET: '1' });
  const afterTool = applyPolicies({ model: 'm', input: repeated(1), tools, reasoning: { summary: 'auto' } }, headers(), cfg, {});
  assert.equal(afterTool.payload.reasoning_budget_tokens, 800);
  assert.deepEqual(afterTool.payload.reasoning, { summary: 'auto' });
  assert.equal(afterTool.payload.max_output_tokens, undefined);
  const fresh = applyPolicies({ model: 'm', input: [user('hi')], tools }, headers(), cfg, {});
  assert.deepEqual(fresh.actions, []);
  // a smaller budget set by the client is kept
  const small = applyPolicies({ input: repeated(1), tools, reasoning_budget_tokens: 300 }, headers(), cfg, {});
  assert.equal(small.payload.reasoning_budget_tokens, 300);
});

test('thinking budget: compaction gets thinking off and an output cap; extra knobs apply after tools', () => {
  const cfg = on({ ROUTER_POLICY_THINKING_BUDGET: '1', ROUTER_THINK_AFTER_TOOL_EFFORT: 'low', ROUTER_MAX_OUTPUT_AFTER_TOOL: '3000' });
  const c = applyPolicies({ model: 'm', input: [user('summarise')], tools: [], reasoning: { effort: 'high', summary: 'auto' } }, headers({ request_kind: 'compaction' }), cfg, {});
  assert.deepEqual(c.payload.reasoning, { effort: 'none', summary: 'auto' });
  assert.equal(c.payload.max_output_tokens, 1200);
  assert.equal(c.payload.reasoning_budget_tokens, undefined);
  const t = applyPolicies({ model: 'm', input: repeated(1), tools, max_output_tokens: 8000 }, headers(), cfg, {});
  assert.equal(t.payload.reasoning.effort, 'low');
  assert.equal(t.payload.max_output_tokens, 3000);
  assert.match(t.actions[0], /^thinking turn: reasoning_budget_tokens=800 reasoning\.effort=low max_output_tokens=3000$/);
});

test('policies compose on one request: loop note plus lower budget', () => {
  const cfg = on({ ROUTER_POLICY_LOOP_BREAKER: '1', ROUTER_POLICY_THINKING_BUDGET: '1' });
  const r = applyPolicies({ model: 'm', input: repeated(3), tools }, headers(), cfg, {});
  assert.equal(r.actions.length, 2);
  assert.equal(r.payload.reasoning_budget_tokens, 800);
  assert.equal(r.payload.input.at(-1).role, 'developer');
});

test('tidy-screen: Windows-MCP screen results lose the taskbar and padding, the same way on every request', () => {
  const screen = '\n Cursor Position: (1, 2)\n All Desktops:\n Name\n---------\nDesktop 1\n\n Focused Window:\n Name       Status\n-------  ------\nNotepad    Normal\n\nUI Tree:\ndesktop\n'
    + '├── window "Notepad"\n│   └── [#0] (10,20) button "Save"  [action: click]\n├── window "Taskbar"\n│   └── pane "Taskbar"\n│       ├── [#26] (41,2124) button "Start"\n├── window ""\n└── window "Settings"\n';
  const text = JSON.stringify([screen]);
  const input = () => [user('save it'),
    { type: 'function_call', call_id: 's1', name: 'Snapshot', namespace: 'mcp__windows_mcp', arguments: '{}' },
    result('s1', [{ type: 'input_text', text: 'Wall time: 0.3 seconds\nOutput:' }, { type: 'input_text', text }]),
    call('c1', 'Snapshot', {}), result('c1', text)];
  const cfg = on({ ROUTER_POLICY_TIDY_SCREEN: '1' });
  const a = applyPolicies({ model: 'm', input: input() }, headers(), cfg);
  const b = applyPolicies({ model: 'm', input: input() }, headers(), cfg);
  assert.deepEqual(a.actions, ['tidy-screen: 1 results']);
  assert.deepEqual(a.payload.input, b.payload.input, 'same input, same tidied history');
  const tidied = JSON.parse(a.payload.input[2].output[1].text)[0];
  assert.match(tidied, /button "Save"/);
  assert.match(tidied, /window "Settings"/);
  assert.doesNotMatch(tidied, /Taskbar|Start|Desktop 1|window ""| {2}/);
  assert.equal(a.payload.input[4].output, text, 'a Snapshot tool from another server is left alone');
});

test('desktop thinking cap: only a request that follows a Windows-MCP result gets the budget', () => {
  const desktop = { type: 'function_call', call_id: 'd1', name: 'Click', namespace: 'mcp__windows_mcp', arguments: '{}' };
  const cfg = on({ ROUTER_THINK_AFTER_DESKTOP: '600' });
  const a = applyPolicies({ model: 'm', input: [user('click save'), desktop, result('d1', 'ok')] }, headers(), cfg);
  assert.equal(a.payload.reasoning_budget_tokens, 600);
  assert.deepEqual(a.actions, ['desktop thinking cap: reasoning_budget_tokens=600']);
  const b = applyPolicies({ model: 'm', input: [user('list files'), call('c1', 'shell', {}), result('c1', 'a.txt')] }, headers(), cfg);
  assert.deepEqual(b.actions, [], 'a shell result is left alone');
  const c = applyPolicies({ model: 'm', input: [user('click save'), desktop, result('d1', 'ok'), user('thanks')] }, headers(), cfg);
  assert.deepEqual(c.actions, [], 'a user message after the result is left alone');
});
