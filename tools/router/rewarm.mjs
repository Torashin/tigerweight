// Cache rebuild after a reload: the last conversation sent to each model is replayed with 1 output token so the engine
// reads the prompt again and the next real request finds it cached. The reply is discarded.
// The replay is the last request plus the answer that came back, the same prefix the next real request starts with.
// When the answer ended in a tool call, only the request is replayed: a call without its output is not a valid
// history, and the next request adds the call and its output anyway.

import { messagesUsage } from './anthropic.mjs';

const CALL_TYPES = new Set(['function_call', 'custom_tool_call', 'local_shell_call', 'mcp_call', 'tool_search_call']);

export function replayBody(api, body, output) {
  const next = structuredClone(body);
  next.stream = false;
  if (api === 'responses') {
    const items = Array.isArray(output) ? output : [];
    const endsInCall = items.some(item => CALL_TYPES.has(item?.type));
    if (!endsInCall && items.length) {
      const input = typeof next.input === 'string'
        ? [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: next.input }] }]
        : [...(next.input ?? [])];
      // Strata's output items carry ids and statuses; Codex sends them back the same way.
      next.input = [...input, ...structuredClone(items)];
    }
    next.max_output_tokens = 1;
    return next;
  }
  if (api === 'messages') {
    const blocks = output?.content ?? [];
    if (blocks.length && !blocks.some(block => block.type === 'tool_use')) next.messages = [...next.messages, structuredClone(output)];
    next.max_tokens = 1;
    return next;
  }
  delete next.stream_options;
  delete next.max_completion_tokens;
  if (output && !output.tool_calls?.length) next.messages = [...(next.messages ?? []), structuredClone(output)];
  next.max_tokens = 1;
  return next;
}

export function createRewarmStore() {
  const last = new Map();      // model -> { api, path, headers, body, output, at }
  const check = new Set();     // models whose next real request should report cached tokens
  return {
    remember(model, entry) {
      last.set(model, entry);
    },
    get: model => last.get(model),
    expectCacheReport: model => check.add(model),
    // true once, for the first real request after a rewarm
    takeCacheReport: model => check.delete(model),
  };
}

// Replays the entry against the engine. -> { ok, ms, inputTokens, cachedTokens, status, error }
export async function rewarm(entry, { upstream, timeoutMs, fetchFn = fetch, now = Date.now }) {
  const started = now();
  try {
    const response = await fetchFn(`${upstream}${entry.path}`, {
      method: 'POST',
      headers: { ...entry.headers, 'content-type': 'application/json' },
      body: JSON.stringify(replayBody(entry.api, entry.body, entry.output)),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    let usage = null;
    try {
      usage = JSON.parse(text).usage ?? null;
    } catch {
      // the figures stay null
    }
    return {
      ok: response.ok,
      status: response.status,
      ms: now() - started,
      ...(entry.api === 'messages' ? messagesUsage(usage) : {
        inputTokens: usage?.input_tokens ?? usage?.prompt_tokens ?? null,
        cachedTokens: usage?.input_tokens_details?.cached_tokens ?? usage?.prompt_tokens_details?.cached_tokens ?? null,
      }),
      error: response.ok ? null : text.slice(0, 200),
    };
  } catch (error) {
    return { ok: false, status: null, ms: now() - started, inputTokens: null, cachedTokens: null, error: error.message };
  }
}
