import assert from 'node:assert/strict';
import test from 'node:test';
import { applyMessagesPolicies, lastUserText, messagesPath, requestKind, streamError } from '../anthropic.mjs';
import { chatCommand, commandReply } from '../chat-commands.mjs';
import { loadPolicyConfig } from '../policies.mjs';
import { replayBody } from '../rewarm.mjs';
import { createStreamObserver } from '../stream-stats.mjs';

// Shapes follow requests captured from Claude Code 2.1.356 against a mock server.
const tools = [{ name: 'PowerShell', input_schema: {} }];
const text = t => ({ type: 'text', text: t });
const note = { role: 'system', content: [text('# Environment')] };
const live = loadPolicyConfig({ ROUTER_POLICY_NO_SWITCH_AUX: '1', ROUTER_POLICY_TIDY_SCREEN: '1', ROUTER_THINK_AFTER_DESKTOP: '600' });
const use = (id, name) => ({ role: 'assistant', content: [{ type: 'tool_use', id, name, input: {} }] });
const result = (id, content) => ({ role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] });

test('paths and request kinds', () => {
  assert.equal(messagesPath('/v1/messages'), 'messages');
  assert.equal(messagesPath('/v1/messages/count_tokens'), 'count_tokens');
  assert.equal(messagesPath('/v1/responses'), null);
  assert.equal(requestKind({ tools }), 'turn');
  assert.equal(requestKind({ tools: [] }), 'aux');
});

test('aux requests stay on the loaded model and do not think; turns are unchanged', () => {
  const aux = applyMessagesPolicies({ model: 'qwen4', messages: [] }, live, { activeModel: 'inkling' });
  assert.equal(aux.payload.model, 'inkling');
  assert.deepEqual(aux.payload.thinking, { type: 'disabled' });
  const asked = applyMessagesPolicies({ model: 'm', messages: [], thinking: { type: 'adaptive' } }, live, { activeModel: 'm' });
  assert.deepEqual(asked.actions, []);
  const turn = { model: 'qwen4', messages: [{ role: 'user', content: 'hi' }], tools };
  assert.equal(applyMessagesPolicies(turn, live, { activeModel: 'inkling' }).payload, turn);
});

test('desktop results are shortened, and thinking is capped only right after one', () => {
  const screen = '├── window ""\nSave      button';
  const history = [use('a', 'mcp__windows-mcp__Snapshot'), result('a', [text(screen)]), note];
  const after = applyMessagesPolicies({ model: 'm', messages: history, tools }, live);
  assert.equal(after.payload.messages[1].content[0].content[0].text, 'Save button');
  assert.equal(after.payload.reasoning_budget_tokens, 600);
  const later = applyMessagesPolicies({ model: 'm', messages: [...history, use('b', 'Read'), result('b', screen)], tools }, live);
  assert.equal(later.payload.reasoning_budget_tokens, undefined);
  assert.equal(later.payload.messages.at(-1).content[0].content, screen);
});

test('commands are found behind reminders and slash-command tags, not in tool results', () => {
  const ask = content => ({ messages: [{ role: 'user', content }, note], tools });
  assert.equal(chatCommand('messages', ask([text('<system-reminder>\nrules\n</system-reminder>\n'), text('/status')])), '/status');
  assert.equal(chatCommand('messages', ask([text('<command-message>strata-unload</command-message>\n<command-name>/strata-unload</command-name>'), text('/unload\n')])), '/unload');
  assert.equal(chatCommand('messages', ask([text('do X'), text('[Request interrupted by user]'), text('/reload')])), '/reload');
  assert.equal(chatCommand('messages', ask([text('/reload'), text('do X')])), null);
  assert.equal(chatCommand('messages', ask('what does /status do?')), null);
  assert.equal(lastUserText({ messages: [result('a', '/status')] }), null);
});

test('a command reply read back by the observer gives the same text', () => {
  const observer = createStreamObserver({ api: 'messages', stream: true });
  observer.push(commandReply('messages', true, 'Unloaded.', 'm').body);
  assert.deepEqual(observer.finish().output, { role: 'assistant', content: [text('Unloaded.')] });
  assert.equal(JSON.parse(commandReply('messages', false, 'x', 'm').body).content[0].text, 'x');
});

test('stream figures count the cached prompt; the decode rate comes from the delta times', () => {
  let clock = 0;
  const observer = createStreamObserver({ api: 'messages', stream: true, now: () => (clock += 1000) });
  const push = event => observer.push(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  push({ type: 'message_start', message: { usage: { input_tokens: 100, cache_read_input_tokens: 900, output_tokens: 1 } } });
  push({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } });
  for (const thinking of ['a', 'b']) push({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking } });
  push({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 41 } });
  const stats = observer.finish();
  assert.equal(stats.inputTokens, 1000);
  assert.equal(stats.cachedTokens, 900);
  assert.equal(stats.outputTokens, 41);
  assert.ok(stats.decodeTokS > 0);
  assert.equal(stats.output.content[0].thinking, 'ab');
});

test('replay adds a text answer, leaves out a tool call, and asks for one token', () => {
  const body = { model: 'm', stream: true, max_tokens: 16384, messages: [{ role: 'user', content: 'hi' }] };
  const answered = replayBody('messages', body, { role: 'assistant', content: [text('hello')] });
  assert.equal(answered.messages.length, 2);
  assert.equal(answered.max_tokens, 1);
  assert.equal(answered.stream, false);
  assert.equal(replayBody('messages', body, use('a', 'Read')).messages.length, 1);
});

test('an error event keeps Strata\'s own error and wraps plain text', () => {
  const data = message => JSON.parse(streamError(message).split('data: ')[1]);
  const own = { type: 'error', error: { type: 'invalid_request_error', message: 'prompt is too long' } };
  assert.deepEqual(data(JSON.stringify(own)), own);
  assert.deepEqual(data('HTTP 500'), { type: 'error', error: { type: 'api_error', message: 'HTTP 500' } });
});
