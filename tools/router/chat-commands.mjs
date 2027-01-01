// Chat commands: a request whose latest input is a user message of exactly /status, /reload or /unload is answered by
// the router without calling the model. The reply mirrors what Strata itself sends (serve/responses.py Assembler and
// the chat chunk builder in serve/server.py): for /v1/responses the typed events response.created, in_progress,
// output_item.added, content_part.added, output_text.delta, output_text.done, content_part.done, output_item.done and
// response.completed with usage; for /v1/chat/completions a role chunk, a content chunk, a stop chunk with usage and
// [DONE]. Non-streaming requests get the final object. /v1/messages (Claude Code) is in anthropic.mjs.
import { randomBytes } from 'node:crypto';
import { lastUserText, messageEvents } from './anthropic.mjs';
import { classifyRequest } from './request-kind.mjs';

export const COMMANDS = new Set(['/status', '/reload', '/unload']);

function partsText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return null;
  const texts = content.filter(p => ['input_text', 'text'].includes(p?.type) && typeof p.text === 'string').map(p => p.text);
  return texts.length === content.length ? texts.join('') : null;   // an image or file alongside: not a command
}

// -> '/status' | '/reload' | '/unload' | null
export function chatCommand(api, payload, headers = {}) {
  let text = null;
  if (api === 'responses') {
    if (classifyRequest(headers, payload).kind !== 'turn') return null;
    const input = payload?.input;
    if (typeof input === 'string') text = input;
    else if (Array.isArray(input)) {
      const last = input.at(-1);
      if (last?.role === 'user' && (last.type === undefined || last.type === 'message')) text = partsText(last.content);
    }
  } else if (api === 'messages') {
    text = lastUserText(payload);
  } else {
    const last = Array.isArray(payload?.messages) ? payload.messages.at(-1) : null;
    if (last?.role === 'user') text = partsText(last.content);
  }
  const command = typeof text === 'string' ? text.trim() : null;
  return COMMANDS.has(command) ? command : null;
}

const newId = prefix => `${prefix}_${randomBytes(12).toString('hex')}`;

export function responsesEvents(text, model, now = () => Math.floor(Date.now() / 1000)) {
  let seq = 0;
  const event = (type, data) => ({ type, sequence_number: seq++, ...data });
  const response = {
    id: newId('resp'), object: 'response', created_at: now(), status: 'in_progress', background: false, error: null,
    incomplete_details: null, model, output: [], parallel_tool_calls: true, previous_response_id: null,
    store: false, tool_choice: 'auto', tools: [], usage: null, metadata: {},
  };
  const snapshot = () => structuredClone(response);
  const events = [event('response.created', { response: snapshot() }), event('response.in_progress', { response: snapshot() })];
  const item = { id: newId('msg'), type: 'message', status: 'in_progress', role: 'assistant', content: [] };
  events.push(event('response.output_item.added', { output_index: 0, item: structuredClone(item) }));
  const part = { type: 'output_text', text: '', annotations: [], logprobs: [] };
  events.push(event('response.content_part.added', { item_id: item.id, output_index: 0, content_index: 0, part: structuredClone(part) }));
  events.push(event('response.output_text.delta', { item_id: item.id, output_index: 0, content_index: 0, delta: text, logprobs: [] }));
  part.text = text;
  item.content.push(part);
  item.status = 'completed';
  events.push(event('response.output_text.done', { item_id: item.id, output_index: 0, content_index: 0, text, logprobs: [] }));
  events.push(event('response.content_part.done', { item_id: item.id, output_index: 0, content_index: 0, part: structuredClone(part) }));
  events.push(event('response.output_item.done', { output_index: 0, item: structuredClone(item) }));
  response.output = [item];
  response.status = 'completed';
  response.completed_at = now();
  response.usage = {
    input_tokens: 0, input_tokens_details: { cached_tokens: 0 },
    output_tokens: 0, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 0,
  };
  events.push(event('response.completed', { response: snapshot() }));
  return events;
}

export function chatChunks(text, model, now = () => Math.floor(Date.now() / 1000)) {
  const id = newId('chatcmpl');
  const created = now();
  const chunk = (delta, finish = null) => ({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta, finish_reason: finish }] });
  const last = chunk({}, 'stop');
  last.usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
  return [chunk({ role: 'assistant', content: '' }), chunk({ content: text }), last];
}

export function chatCompletion(text, model, now = () => Math.floor(Date.now() / 1000)) {
  return {
    id: newId('chatcmpl'), object: 'chat.completion', created: now(), model,
    choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  };
}

// The wire text of the reply: { contentType, body }.
export function commandReply(api, stream, text, model) {
  if (api === 'responses') {
    const events = responsesEvents(text, model);
    if (!stream) return { contentType: 'application/json; charset=utf-8', body: JSON.stringify(events.at(-1).response) };
    return { contentType: 'text/event-stream; charset=utf-8', body: events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('') };
  }
  if (api === 'messages') {
    const { message, events } = messageEvents(text, model);
    if (!stream) return { contentType: 'application/json; charset=utf-8', body: JSON.stringify(message) };
    return { contentType: 'text/event-stream; charset=utf-8', body: events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('') };
  }
  if (!stream) return { contentType: 'application/json; charset=utf-8', body: JSON.stringify(chatCompletion(text, model)) };
  return { contentType: 'text/event-stream; charset=utf-8', body: `${chatChunks(text, model).map(c => `data: ${JSON.stringify(c)}\n\n`).join('')}data: [DONE]\n\n` };
}

// Writes the reply; when keep-alive comments already opened an SSE stream, only the events are added.
export function writeCommandReply(response, api, stream, text, model) {
  const reply = commandReply(api, stream, text, model);
  if (!response.headersSent) {
    response.writeHead(200, { 'content-type': reply.contentType, 'cache-control': 'no-cache' });
  }
  response.end(reply.body);
}

const mib = n => (Number.isFinite(n) ? `${n} MiB` : 'n/a');

// s: { profile, model, vram (gpu-counters summary or null), medianTokS, recentTokS, lastReload, pending, flags }
function loadedText(s) {
  if (!s.profile) return 'none';
  const name = `${s.model ?? 'unknown model'} (profile ${s.profile})`;
  if (s.loaded === true) return name;
  return s.loaded === false ? `none. ${name} is selected and loads on the next request` : `unknown. ${name} is selected, but its server didn't say`;
}

// s.loaded: whether the engine holds the model now (true, false, or null when it gave no answer).
export function statusText(s) {
  const lines = [`Router status`, `- Loaded: ${loadedText(s)}`];
  if (s.vram) {
    lines.push(`- Engine VRAM: dedicated ${mib(s.vram.engineDedicatedMiB)}, shared ${mib(s.vram.engineSharedMiB)}`);
    lines.push(`- Card: dedicated ${mib(s.vram.adapterDedicatedMiB)}, shared ${mib(s.vram.adapterSharedMiB)}; other programs ${mib(s.vram.othersMiB)}`);
  } else {
    lines.push('- VRAM: no counter sample yet');
  }
  lines.push(`- Decode: median ${s.medianTokS ? `${s.medianTokS.toFixed(1)} tok/s` : 'n/a'}${s.recentTokS?.length ? ` (last ${s.recentTokS.map(n => n.toFixed(0)).join(', ')})` : ''}`);
  const r = s.lastReload;
  lines.push(r ? `- Last reload: ${new Date(r.at).toISOString()} (${r.reason}) ${r.ok ? `ok in ${(r.ms / 1000).toFixed(1)} s` : `failed: ${r.error}`}` : '- Last reload: none');
  if (s.pending) lines.push(`- Reload waiting: ${s.pending}`);
  lines.push(`- Features: ${s.flags}`);
  return lines.join('\n');
}
