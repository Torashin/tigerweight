// Shortens Windows-MCP Snapshot and Screenshot results in a request's history. The same text always gives the same
// result, so every later request sends identical history and Strata's prompt cache still matches.
// Removed: the virtual-desktop list, the taskbar's buttons, unnamed windows and table padding (28% of the text in
// one recorded desktop run). The app windows' own elements are kept.

const SCREEN_TOOL = /^(?:mcp__windows[_-]mcp__)?(?:Snapshot|Screenshot)$/;

const isScreenCall = item => isDesktopCall(item) && SCREEN_TOOL.test(item.name ?? '');

// Claude Code's tool_use blocks (anthropic.mjs) carry the server's name with a hyphen.
export const isScreenUse = block => isDesktopUse(block) && SCREEN_TOOL.test(block.name);
export const isDesktopUse = block => block?.type === 'tool_use' && (block.name ?? '').startsWith('mcp__windows-mcp__');

const isDesktopCall = item => item?.type === 'function_call'
  && ((item.name ?? '').startsWith('mcp__windows_mcp__') || /windows_mcp/.test(item.namespace ?? ''));

// Whether the request's last item is the result of a Windows-MCP call.
export function followsDesktopOutput(input) {
  const last = Array.isArray(input) ? input.at(-1) : null;
  if (last?.type !== 'function_call_output') return false;
  return input.some(item => isDesktopCall(item) && item.call_id === last.call_id);
}

export function tidyScreenText(text) {
  return text
    .replace(/All Desktops:[\s\S]*?(?=\n\s*Focused Window)/, '')
    .replace(/├── window "Taskbar"\n(?:│ .*\n)+/, '')
    .replace(/^[├└]── window ""\n/gm, '')
    .replace(/ {2,}/g, ' ')
    .replace(/-{3,}/g, '-');
}

// Windows-MCP sends its text as a JSON array of strings; anything else is tidied as plain text.
export function tidyPart(text) {
  if (text.startsWith('["')) {
    try {
      const parts = JSON.parse(text);
      if (Array.isArray(parts) && parts.every(p => typeof p === 'string')) return JSON.stringify(parts.map(tidyScreenText));
    } catch { /* not the array form */ }
  }
  return tidyScreenText(text);
}

// Returns the number of results changed; `input` is edited in place.
export function tidyScreenResults(input) {
  if (!Array.isArray(input)) return 0;
  const screenCalls = new Set(input.filter(isScreenCall).map(item => item.call_id));
  let changed = 0;
  for (const item of input) {
    if (item?.type !== 'function_call_output' || !screenCalls.has(item.call_id)) continue;
    const before = JSON.stringify(item.output);
    if (typeof item.output === 'string') item.output = tidyPart(item.output);
    else if (Array.isArray(item.output)) {
      for (const part of item.output) if (part?.type === 'input_text' && typeof part.text === 'string') part.text = tidyPart(part.text);
    }
    if (JSON.stringify(item.output) !== before) changed += 1;
  }
  return changed;
}
