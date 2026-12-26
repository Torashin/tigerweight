// Loop breaker: finds a run of identical tool calls with identical results at the end of a request's history
// and builds the note to append. Stateless: Codex resends the whole history, so the router reads the run from `input`.

const CALL_TYPES = new Set(['function_call', 'custom_tool_call', 'local_shell_call', 'mcp_call']);
const OUTPUT_TYPES = new Set(['function_call_output', 'custom_tool_call_output', 'local_shell_call_output', 'mcp_call_output']);

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

export function canonicalArgs(raw) {
  if (typeof raw !== 'string') return JSON.stringify(canonical(raw ?? null));
  try {
    return JSON.stringify(canonical(JSON.parse(raw)));
  } catch {
    return raw.trim();
  }
}

function outputText(item) {
  const out = item.output;
  return typeof out === 'string' ? out : JSON.stringify(canonical(out ?? null));
}

function callSignature(item) {
  const name = item.name ?? item.type;
  const args = item.arguments ?? item.input ?? item.action;
  return { name, args: canonicalArgs(args) };
}

// Completed calls (call plus its output) in history order.
export function completedCalls(input) {
  if (!Array.isArray(input)) return [];
  const outputs = new Map();
  for (const item of input) {
    if (OUTPUT_TYPES.has(item?.type) && item.call_id) outputs.set(item.call_id, outputText(item));
  }
  const calls = [];
  for (const item of input) {
    if (!CALL_TYPES.has(item?.type)) continue;
    const id = item.call_id ?? item.id;
    if (!outputs.has(id)) continue;
    const { name, args } = callSignature(item);
    calls.push({ name, args, output: outputs.get(id) });
  }
  return calls;
}

// -> { name, args, count } for the trailing run of the same call with the same result, or null below `threshold`.
export function detectLoop(input, threshold = 3) {
  const calls = completedCalls(input);
  const last = calls.at(-1);
  if (!last) return null;
  let count = 0;
  for (let i = calls.length - 1; i >= 0; i -= 1) {
    const call = calls[i];
    if (call.name !== last.name || call.args !== last.args || call.output !== last.output) break;
    count += 1;
  }
  return count >= threshold ? { name: last.name, args: last.args, count } : null;
}

export function loopNote({ name, args, count }) {
  const shown = args.length > 120 ? `${args.slice(0, 117)}...` : args;
  return `You already ran ${name} with arguments ${shown} ${count} times; its result was the same each time. `
    + 'Do not run it again. Say what you conclude, then do something different or answer.';
}

export function developerMessage(text) {
  return { type: 'message', role: 'developer', content: [{ type: 'input_text', text }] };
}
