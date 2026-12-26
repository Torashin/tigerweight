// Classifies a Responses request as a normal turn, a compaction or a thread-title request.
// Codex 0.177.4 sends `x-codex-turn-metadata` both as an HTTP header and as client_metadata["x-codex-turn-metadata"]
// (a JSON string): request_kind "turn" | "compaction", thread_source "user" | "thread_title" (Strata reads the same
// field), plus session_id, thread_id, turn_id. Header and field name verified by capturing a real `codex exec` request.
// Without that metadata the body shape decides: compaction and title requests carry no tools.

const META = 'x-codex-turn-metadata';

function parseJson(raw) {
  if (typeof raw !== 'string') return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

export function turnMetadata(headers, payload) {
  const fromHeader = parseJson(Array.isArray(headers?.[META]) ? headers[META][0] : headers?.[META]);
  return fromHeader ?? parseJson(payload?.client_metadata?.[META]);
}

function textOf(items) {
  const parts = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (typeof item?.content === 'string') parts.push(item.content);
    else for (const piece of Array.isArray(item?.content) ? item.content : []) {
      if (typeof piece?.text === 'string') parts.push(piece.text);
    }
  }
  return parts.join('\n');
}

const COMPACTION_RE = /CONTEXT CHECKPOINT|handoff summary|summar(?:y|ize) (?:of )?(?:the )?(?:conversation|progress|work)/i;

function kindFromBody(payload) {
  const noTools = !Array.isArray(payload.tools) || payload.tools.length === 0;
  if (!noTools) return 'turn';
  const format = payload.text?.format;
  if (format?.type === 'json_schema' && format.schema?.properties?.title) return 'title';
  const items = Array.isArray(payload.input) ? payload.input : [];
  if (COMPACTION_RE.test(textOf(items.slice(-3)))) return 'compaction';
  return 'turn';
}

// -> { kind: 'turn' | 'compaction' | 'title', via: 'metadata' | 'body', meta, threadId }
export function classifyRequest(headers, payload) {
  const meta = turnMetadata(headers, payload);
  const threadId = meta?.thread_id ?? payload?.prompt_cache_key ?? null;
  if (meta) {
    if (meta.thread_source === 'thread_title') return { kind: 'title', via: 'metadata', meta, threadId };
    if (meta.request_kind === 'compaction') return { kind: 'compaction', via: 'metadata', meta, threadId };
    return { kind: 'turn', via: 'metadata', meta, threadId };
  }
  return { kind: kindFromBody(payload ?? {}), via: 'body', meta: null, threadId };
}
