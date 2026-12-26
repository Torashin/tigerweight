// Claude Code's requests: Anthropic's /v1/messages and /v1/messages/count_tokens. Strata answers both itself, so the
// router only needs its own features (policies, stats, rewarm, chat commands) to read this format.
import { randomBytes } from 'node:crypto';
import { isDesktopUse, isScreenUse, tidyPart } from './snapshot-tidy.mjs';
import { lowerCap } from './thinking-budget.mjs';

export function messagesPath(pathname) {
  if (pathname === '/v1/messages') return 'messages';
  return pathname === '/v1/messages/count_tokens' ? 'count_tokens' : null;
}

// Titles, summaries and topic checks carry no tools; a conversation turn does.
export const requestKind = payload => (payload.tools?.length ? 'turn' : 'aux');

const blocksOf = message => (Array.isArray(message?.content) ? message.content : []);
// Claude Code puts its own notes in system messages after the user's, so the last message is often not the turn's input.
const lastInput = payload => (Array.isArray(payload?.messages) ? payload.messages.findLast(m => m.role !== 'system') : null);

function tidyResult(block) {
  const before = JSON.stringify(block.content);
  if (typeof block.content === 'string') block.content = tidyPart(block.content);
  else for (const part of blocksOf(block)) if (part.type === 'text') part.text = tidyPart(part.text);
  return JSON.stringify(block.content) !== before;
}

// The policies.mjs rules that apply here. Returns { payload, kind, threadId, actions } as applyPolicies does.
export function applyMessagesPolicies(payload, cfg, { activeModel = null, sessionId = null } = {}) {
  const kind = requestKind(payload);
  const next = structuredClone(payload);
  const actions = [];

  if (kind === 'aux' && cfg.noSwitchAux && activeModel && next.model !== activeModel) {
    actions.push(`no-switch aux request: model ${next.model} -> ${activeModel}`);
    next.model = activeModel;
  }

  // Strata thinks unless told not to, and these requests allow so few tokens that no answer would be left.
  if (kind === 'aux' && !next.thinking && !next.output_config?.effort) {
    next.thinking = { type: 'disabled' };
    actions.push('thinking off for aux request');
  }

  const uses = (next.messages ?? []).flatMap(blocksOf);
  if (cfg.tidyScreen) {
    const screens = new Set(uses.filter(isScreenUse).map(block => block.id));
    const n = uses.filter(block => block.type === 'tool_result' && screens.has(block.tool_use_id) && tidyResult(block)).length;
    if (n) actions.push(`tidy-screen: ${n} results`);
  }

  if (cfg.afterDesktopBudget) {
    const desktop = new Set(uses.filter(isDesktopUse).map(block => block.id));
    if (blocksOf(lastInput(next)).some(block => block.type === 'tool_result' && desktop.has(block.tool_use_id))) {
      next.reasoning_budget_tokens = lowerCap(next.reasoning_budget_tokens, cfg.afterDesktopBudget);
      actions.push(`desktop thinking cap: reasoning_budget_tokens=${next.reasoning_budget_tokens}`);
    }
  }
  return { payload: actions.length ? next : payload, kind, threadId: sessionId, actions };
}

// What the user typed last, without the reminders and slash-command tags Claude Code adds; null when it is not plain
// text. An interrupted turn's text can stand in earlier blocks of the same message, so only the last one counts.
export function lastUserText(payload) {
  const last = lastInput(payload);
  if (last?.role !== 'user') return null;
  const blocks = typeof last.content === 'string' ? [{ type: 'text', text: last.content }] : blocksOf(last);
  if (!blocks.every(block => block.type === 'text')) return null;
  return blocks
    .map(block => block.text.replace(/<(system-reminder|command-message|command-name|command-args)>[\s\S]*?<\/\1>/g, '').trim())
    .findLast(Boolean) ?? null;
}

// Anthropic counts cached prompt tokens apart from input_tokens; the router's figures use the whole prompt.
export function messagesUsage(usage) {
  if (!usage) return { inputTokens: null, cachedTokens: null, outputTokens: null };
  const cached = usage.cache_read_input_tokens ?? 0;
  return {
    inputTokens: (usage.input_tokens ?? 0) + cached + (usage.cache_creation_input_tokens ?? 0),
    cachedTokens: cached,
    outputTokens: usage.output_tokens ?? null,
  };
}

const DELTA_FIELD = { text_delta: 'text', thinking_delta: 'thinking', signature_delta: 'signature' };

// Rebuilds the assistant message from its stream events, for the rewarm replay.
export function createMessageCollector() {
  let usage = null;
  let blocks = [];
  return {
    push(event) {
      if (event.type === 'message_start') usage = { ...event.message?.usage };
      else if (event.type === 'message_delta') usage = { ...usage, ...event.usage };
      else if (event.type === 'content_block_start') blocks[event.index] = { ...event.content_block };
      else if (event.type === 'content_block_delta') {
        const field = DELTA_FIELD[event.delta?.type];
        if (field && blocks[event.index]) blocks[event.index][field] = (blocks[event.index][field] ?? '') + event.delta[field];
      }
    },
    set(body) {
      usage = body.usage ?? null;
      blocks = body.content ?? [];
    },
    usage: () => usage,
    output: () => (blocks.length ? { role: 'assistant', content: blocks.filter(Boolean) } : null),
  };
}

// Strata's own error bodies are already in this format and go through as they are.
export function streamError(message) {
  let body = null;
  try {
    body = JSON.parse(message);
  } catch { /* plain text */ }
  if (body?.type !== 'error') body = { type: 'error', error: { type: 'api_error', message } };
  return `event: error\ndata: ${JSON.stringify(body)}\n\n`;
}

// A finished text reply as the message object and as its stream events.
export function messageEvents(text, model) {
  const message = {
    id: `msg_${randomBytes(12).toString('hex')}`, type: 'message', role: 'assistant', model,
    content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 },
  };
  return {
    message,
    events: [
      { type: 'message_start', message: { ...message, content: [], stop_reason: null } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 0 } },
      { type: 'message_stop' },
    ],
  };
}
