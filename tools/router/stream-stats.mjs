// Reads a Strata response as it passes through the router: decode rate, token counts and the assistant output.
// Strata puts llama.cpp-style `timings` on the final event (Responses: response.completed / response.incomplete;
// chat completions: the chunk with usage; non-streaming: the top level). timings.predicted_per_second is the engine's
// own decode rate, first generated token to last, prompt reading excluded (serve/server_parts/core.py answer_speed).
// Without timings the rate falls back to output tokens over the time from the first to the last output event.

import { createMessageCollector, messagesUsage } from './anthropic.mjs';

const OUTPUT_EVENT_RE = /^response\.(?:output_text|reasoning_text|reasoning_summary_text|function_call_arguments|custom_tool_call_input)\.delta$/;

export function createStreamObserver({ api, stream, now = Date.now }) {
  let buffer = '';
  let whole = '';
  let firstAt = null;
  let lastAt = null;
  let timings = null;
  let usage = null;
  let response = null;          // Responses: the final response object
  const chat = { content: '', reasoning: '', toolCalls: [], sawDelta: false };

  const message = createMessageCollector();   // /v1/messages

  const onEvent = data => {
    if (data === '[DONE]') return;
    let event;
    try {
      event = JSON.parse(data);
    } catch {
      return;
    }
    if (api === 'messages') {
      message.push(event);
      if (event.type === 'content_block_delta') {
        firstAt ??= now();
        lastAt = now();
      }
      timings = event.timings ?? timings;
      return;
    }
    if (api === 'responses') {
      if (OUTPUT_EVENT_RE.test(event.type ?? '')) {
        firstAt ??= now();
        lastAt = now();
      }
      if (event.type === 'response.completed' || event.type === 'response.incomplete') {
        response = event.response ?? null;
        usage = response?.usage ?? usage;
        timings = event.timings ?? timings;
      }
      return;
    }
    const delta = event.choices?.[0]?.delta;
    if (delta) {
      if (delta.content || delta.reasoning_content || delta.tool_calls) {
        firstAt ??= now();
        lastAt = now();
        chat.sawDelta = true;
      }
      if (typeof delta.content === 'string') chat.content += delta.content;
      if (typeof delta.reasoning_content === 'string') chat.reasoning += delta.reasoning_content;
      for (const call of delta.tool_calls ?? []) {
        const slot = chat.toolCalls[call.index ?? 0] ??= { id: call.id, type: 'function', function: { name: '', arguments: '' } };
        if (call.id) slot.id = call.id;
        if (call.function?.name) slot.function.name += call.function.name;
        if (call.function?.arguments) slot.function.arguments += call.function.arguments;
      }
    }
    if (event.usage) usage = event.usage;
    if (event.timings) timings = event.timings;
  };

  const decodeRate = outputTokens => {
    const engine = Number(timings?.predicted_per_second) || null;
    if (engine || !(outputTokens > 1) || firstAt === null || lastAt <= firstAt) return engine;
    return Math.round(((outputTokens - 1) / ((lastAt - firstAt) / 1000)) * 10) / 10;
  };

  return {
    push(chunk) {
      const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
      if (!stream) {
        whole += text;
        return;
      }
      buffer += text;
      let end;
      while ((end = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const data = block.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
        if (data) onEvent(data);
      }
    },

    // -> { decodeTokS, outputTokens, inputTokens, cachedTokens, output } ; output is what to replay after the request:
    // Responses: the response's output items; chat: one assistant message.
    finish() {
      if (!stream && whole) {
        try {
          const body = JSON.parse(whole);
          timings = body.timings ?? null;
          usage = body.usage ?? null;
          if (api === 'responses') response = body;
          else if (api === 'messages') message.set(body);
          else {
            const message = body.choices?.[0]?.message;
            if (message) {
              chat.content = message.content ?? '';
              chat.toolCalls = message.tool_calls ?? [];
              chat.sawDelta = true;
            }
          }
        } catch {
          // not JSON (an error page): no figures
        }
      }
      if (api === 'messages') {
        const figures = messagesUsage(message.usage());
        return { decodeTokS: decodeRate(figures.outputTokens), ...figures, output: message.output() };
      }
      const outputTokens = usage?.output_tokens ?? usage?.completion_tokens ?? timings?.predicted_n ?? null;
      const inputTokens = usage?.input_tokens ?? usage?.prompt_tokens ?? null;
      const cachedTokens = usage?.input_tokens_details?.cached_tokens ?? usage?.prompt_tokens_details?.cached_tokens ?? null;
      const decodeTokS = decodeRate(outputTokens);
      let output = null;
      if (api === 'responses') output = Array.isArray(response?.output) ? response.output : null;
      else if (chat.sawDelta) {
        output = { role: 'assistant', content: chat.content };
        if (chat.toolCalls.length) output.tool_calls = chat.toolCalls.filter(Boolean);
      }
      return { decodeTokS, outputTokens, inputTokens, cachedTokens, output };
    },
  };
}
