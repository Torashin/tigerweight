import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRewarmStore, replayBody, rewarm } from '../rewarm.mjs';
import { chatCommand, chatChunks, commandReply, responsesEvents, statusText, writeCommandReply } from '../chat-commands.mjs';

const user = text => ({ type: 'message', role: 'user', content: [{ type: 'input_text', text }] });
const message = { type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'Hi' }] };
const reasoning = { type: 'reasoning', id: 'rs_1', content: [{ type: 'reasoning_text', text: 'think' }] };
const call = { type: 'function_call', id: 'fc_1', call_id: 'c1', name: 'exec_command', arguments: '{}' };

test('Responses replay: request plus the answer, 1 output token, not streamed; the stored body is not changed', () => {
  const body = { model: 'q', stream: true, input: [user('hello')], max_output_tokens: 9000, tools: [{ type: 'function', name: 'exec_command' }] };
  const next = replayBody('responses', body, [reasoning, message]);
  assert.equal(next.stream, false);
  assert.equal(next.max_output_tokens, 1);
  assert.deepEqual(next.input, [user('hello'), reasoning, message]);
  assert.deepEqual(next.tools, body.tools, 'same tools, so the prompt prefix matches');
  assert.equal(body.input.length, 1);
  assert.deepEqual(replayBody('responses', { input: 'hi' }, [message]).input, [user('hi'), message]);
});

test('Responses replay: an answer with a tool call replays only the request', () => {
  const next = replayBody('responses', { input: [user('run ls')] }, [reasoning, call]);
  assert.deepEqual(next.input, [user('run ls')]);
  assert.deepEqual(replayBody('responses', { input: [user('x')] }, null).input, [user('x')]);
});

test('chat replay: messages plus the assistant message, max_tokens 1; a tool call answer is left out', () => {
  const body = { messages: [{ role: 'user', content: 'hi' }], stream: true, stream_options: { include_usage: true }, max_completion_tokens: 50 };
  const next = replayBody('chat', body, { role: 'assistant', content: 'Hello' });
  assert.deepEqual(next.messages.at(-1), { role: 'assistant', content: 'Hello' });
  assert.equal(next.max_tokens, 1);
  assert.equal(next.stream_options, undefined);
  assert.equal(next.max_completion_tokens, undefined);
  assert.equal(replayBody('chat', body, { role: 'assistant', content: '', tool_calls: [{ id: 'c' }] }).messages.length, 1);
});

test('rewarm posts the replay to the engine and reads cached tokens; a failure is reported, not thrown', async () => {
  const seen = [];
  const fetchFn = async (url, init) => {
    seen.push({ url, body: JSON.parse(init.body), headers: init.headers });
    return new Response(JSON.stringify({ usage: { input_tokens: 30000, input_tokens_details: { cached_tokens: 12 } } }), { status: 200 });
  };
  const entry = { api: 'responses', path: '/v1/responses', headers: { 'x-codex-turn-metadata': '{}' }, body: { input: [user('a')] }, output: [message] };
  const r = await rewarm(entry, { upstream: 'http://e', timeoutMs: 1000, fetchFn });
  assert.equal(seen[0].url, 'http://e/v1/responses');
  assert.equal(seen[0].body.max_output_tokens, 1);
  assert.equal(seen[0].headers['x-codex-turn-metadata'], '{}');
  assert.deepEqual([r.ok, r.inputTokens, r.cachedTokens], [true, 30000, 12]);
  const failed = await rewarm(entry, { upstream: 'http://e', timeoutMs: 1000, fetchFn: async () => { throw new Error('ECONNREFUSED'); } });
  assert.deepEqual([failed.ok, failed.error], [false, 'ECONNREFUSED']);
});

test('rewarm store keeps the last entry per profile and reports the cache once', () => {
  const store = createRewarmStore();
  store.remember('p', { n: 1 });
  store.remember('p', { n: 2 });
  assert.equal(store.get('p').n, 2);
  assert.equal(store.takeCacheReport('p'), false);
  store.expectCacheReport('p');
  assert.equal(store.takeCacheReport('p'), true);
  assert.equal(store.takeCacheReport('p'), false);
});

const turn = { 'x-codex-turn-metadata': JSON.stringify({ request_kind: 'turn', thread_source: 'user', thread_id: 't' }) };

test('commands are found in the latest user input of a Responses turn, trimmed and exact', () => {
  assert.equal(chatCommand('responses', { input: [user('earlier'), user('  /status \n')] }, turn), '/status');
  assert.equal(chatCommand('responses', { input: '/reload' }, turn), '/reload');
  assert.equal(chatCommand('responses', { input: [{ role: 'user', content: '/unload' }] }, {}), '/unload');
  assert.equal(chatCommand('responses', { input: [user('/status please')] }, turn), null);
  assert.equal(chatCommand('responses', { input: [user('/STATUS')] }, turn), null);
  assert.equal(chatCommand('responses', { input: [user('/status'), call, { type: 'function_call_output', call_id: 'c1', output: 'x' }] }, turn), null, 'a tool output after it');
  assert.equal(chatCommand('responses', { input: [user('/status')] }, { 'x-codex-turn-metadata': JSON.stringify({ request_kind: 'compaction' }) }), null);
  const withImage = { type: 'message', role: 'user', content: [{ type: 'input_text', text: '/status' }, { type: 'input_image', image_url: 'data:' }] };
  assert.equal(chatCommand('responses', { input: [withImage] }, turn), null);
});

test('commands in chat completions come from the last message when it is the user\'s', () => {
  assert.equal(chatCommand('chat', { messages: [{ role: 'user', content: '/status' }] }), '/status');
  assert.equal(chatCommand('chat', { messages: [{ role: 'user', content: [{ type: 'text', text: ' /reload' }] }] }), '/reload');
  assert.equal(chatCommand('chat', { messages: [{ role: 'user', content: '/status' }, { role: 'assistant', content: 'x' }] }), null);
  assert.equal(chatCommand('chat', {}), null);
});

// The event types Strata sent for a reasoning item and then a text message, from a recorded answer, repeats removed.
const recorded = JSON.parse(readFileSync(fileURLToPath(new URL('./fixtures/strata-event-types.json', import.meta.url)), 'utf8'));

test('the Responses reply follows the recorded Strata event order for a text message, ending in response.completed', () => {
  const real = recorded;
  const messageStart = real.lastIndexOf('response.output_item.added');
  const expected = [...real.slice(0, 2), ...real.slice(messageStart, real.indexOf('response.output_item.done', messageStart) + 1), 'response.completed'];
  const events = responsesEvents('Router status', 'qwen4');
  assert.deepEqual(events.map(e => e.type), expected);
  assert.deepEqual(events.map(e => e.sequence_number), events.map((_, i) => i));
  const added = events.find(e => e.type === 'response.output_item.added');
  const delta = events.find(e => e.type === 'response.output_text.delta');
  assert.equal(delta.item_id, added.item.id);
  assert.equal(delta.delta, 'Router status');
  const done = events.at(-1).response;
  assert.equal(done.status, 'completed');
  assert.equal(done.output[0].content[0].text, 'Router status');
  assert.deepEqual(Object.keys(done.usage).sort(), ['input_tokens', 'input_tokens_details', 'output_tokens', 'output_tokens_details', 'total_tokens']);
});

test('wire format: Responses SSE has event and data lines; chat SSE ends with [DONE]; non-stream is one object', () => {
  const r = commandReply('responses', true, 'ok', 'm');
  assert.equal(r.contentType, 'text/event-stream; charset=utf-8');
  const blocks = r.body.trim().split('\n\n');
  assert.equal(blocks.length, 9);
  for (const block of blocks) {
    const [eventLine, dataLine] = block.split('\n');
    assert.equal(JSON.parse(dataLine.slice(6)).type, eventLine.slice(7));
  }
  const c = commandReply('chat', true, 'ok', 'm');
  assert.ok(c.body.endsWith('data: [DONE]\n\n'));
  const chunks = chatChunks('ok', 'm');
  assert.deepEqual(chunks.map(x => x.choices[0].finish_reason), [null, null, 'stop']);
  assert.equal(chunks[1].choices[0].delta.content, 'ok');
  assert.equal(JSON.parse(commandReply('responses', false, 'ok', 'm').body).output[0].content[0].text, 'ok');
  assert.equal(JSON.parse(commandReply('chat', false, 'ok', 'm').body).choices[0].message.content, 'ok');
});

test('writeCommandReply adds only the body when keep-alive comments already sent the headers', () => {
  const calls = [];
  const fake = sent => ({ headersSent: sent, writeHead: (...a) => calls.push(['head', ...a]), end: body => calls.push(['end', body.length > 0]) });
  writeCommandReply(fake(true), 'responses', true, 'ok', 'm');
  assert.deepEqual(calls, [['end', true]]);
  calls.length = 0;
  writeCommandReply(fake(false), 'chat', false, 'ok', 'm');
  assert.equal(calls[0][0], 'head');
  assert.equal(calls[0][1], 200);
});

test('status text names the model, VRAM, decode median and last reload', () => {
  const text = statusText({
    profile: 'coding-qwen4', model: 'qwen4-35b-a3b-compact', loaded: true,
    vram: { engineDedicatedMiB: 11670, engineSharedMiB: 6086, adapterDedicatedMiB: 14747, adapterSharedMiB: 6463, othersMiB: 3078 },
    medianTokS: 61.2, recentTokS: [60, 62.4], lastReload: { at: 0, reason: 'spill: x', ok: true, ms: 31_000 }, pending: null, flags: 'spillReload',
  });
  assert.match(text, /Loaded: qwen4-35b-a3b-compact \(profile coding-qwen4\)/);
  assert.match(text, /Engine VRAM: dedicated 11670 MiB, shared 6086 MiB/);
  assert.match(text, /other programs 3078 MiB/);
  assert.match(text, /median 61\.2 tok\/s \(last 60, 62\)/);
  assert.match(text, /Last reload: 1970-01-01T00:00:00\.000Z \(spill: x\) ok in 31\.0 s/);
  assert.match(statusText({ vram: null, lastReload: null, flags: 'off' }), /Loaded: none[\s\S]*no counter sample yet[\s\S]*Last reload: none/);
});
