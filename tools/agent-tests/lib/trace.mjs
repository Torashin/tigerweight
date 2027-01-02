// Turns codex output (exec --json events or the rollout session file) into one shape:
// { threadId, text, calls[], compactions, usage, error }.
import { canonical, parseJsonl, sha256 } from './util.mjs';

// Playwright MCP renamed the element argument from `ref` to `target`; either one addresses the element.
const REF = ['ref', 'target'];
const BROWSER_REQUIRED = {
  browser_navigate: ['url'], browser_click: [REF], browser_type: [REF, 'text'],
  browser_fill_form: ['fields'], browser_evaluate: ['function'], browser_select_option: [REF, 'values'],
  browser_press_key: ['key'], browser_hover: [REF], browser_wait_for: [], browser_snapshot: [],
  browser_take_screenshot: [], browser_tabs: [], browser_navigate_back: [], browser_close: [],
  browser_console_messages: [], browser_network_requests: [], browser_handle_dialog: ['accept'],
  browser_find: [], browser_drag: [], browser_mouse_move_xy: [], browser_mouse_click_xy: [],
  browser_mouse_down: [], browser_mouse_up: [], browser_mouse_drag_xy: [], browser_mouse_wheel: []
};
// Windows-MCP 0.9.1, the tools enabled in the Codex config.
const DESKTOP_REQUIRED = {
  Snapshot: [], Screenshot: [], Click: [], Type: ['text'], Scroll: [], Move: [], Shortcut: ['shortcut'],
  Wait: ['duration'], WaitFor: ['condition'], App: [], Clipboard: ['mode'], MultiSelect: [], MultiEdit: [],
  ControlStatus: [], DisplayInventory: []
};
// Arrays are alternatives: the call is valid when any one name is present.
const REQUIRED = {
  ...BROWSER_REQUIRED,
  ...DESKTOP_REQUIRED,
  shell: [['command', 'cmd']], shell_command: [['command', 'cmd']], exec_command: [['cmd', 'command']],
  local_shell: [['command']], apply_patch: [['input', 'patch']], write_stdin: ['session_id'],
  fetch_url: ['url'], tool_search: ['query'], update_plan: ['plan'], view_image: ['path'],
  web_search: [], list_mcp_resources: [], list_mcp_resource_templates: [], read_mcp_resource: ['uri'],
  // Claude Code built-ins (reference driver)
  Bash: ['command'], PowerShell: ['command'], Read: ['file_path'], Write: ['file_path', 'content'],
  Edit: ['file_path', 'old_string', 'new_string'], Glob: ['pattern'], Grep: ['pattern'], WebFetch: ['url'], ToolSearch: ['query'],
  Monitor: [], EnterWorktree: [], ExitWorktree: [],
  Skill: ['skill'], TodoWrite: ['todos'], TaskCreate: ['subject'], TaskUpdate: ['taskId'], TaskGet: ['taskId'], TaskList: [],
  TaskOutput: ['task_id'], TaskStop: [], AskUserQuestion: ['questions'], NotebookEdit: ['notebook_path'],
  brave_web_search: ['query'], brave_news_search: ['query'], brave_image_search: ['query'],
  brave_video_search: ['query'], brave_local_search: ['query'], brave_place_search: ['query']
};
// Claude Code's own words when a tool would need a person to approve it.
const REFUSED_OUTPUT = /requested permissions? to use|haven't granted it|permission to use .{0,80}(?:denied|has been denied)|requires approval/i;
const REJECTED_OUTPUT = /failed to parse function arguments|unsupported call|unknown (tool|function)|tool .{0,40}not found|invalid arguments|InputValidationError|No such tool available/i;

export function shortName(name) {
  return String(name || '').replace(/^.*__/, '');
}

const commandText = args => {
  const c = args?.command ?? args?.cmd ?? args?.input;
  return Array.isArray(c) ? c.join(' ') : typeof c === 'string' ? c : '';
};

// Only real file extensions: `$j.port` or `console.log` in a command are code, not files.
const PATH = /[\w.~\\/:-]+\.(?:txt|md|json|jsonl|js|mjs|cjs|ts|py|log|csv|html?|ya?ml|toml|sh|ps1|xml|css|ini|cfg|lock)\b/gi;
const WRITE = /(^|[\s;|&])(?:>>?|tee|Move-Item|Copy-Item|robocopy|Set-Item|Clear-Content|Expand-Archive|Set-Content|Add-Content|Out-File|sed\s+-i|mv|move|cp|copy|rm|del|Remove-Item|New-Item|mkdir|touch|Rename-Item|git\s+(?:add|commit|checkout|apply)|npm\s+install)\b|>>?\s*\S|writeFileSync|open\([^)]*['"]w/;
const READ = /\b(?:cat|type|Get-Content|gc|head|tail|more|less|nl|bat|sed\s+-n|rg|grep|Select-String|findstr)\b/;

// Browser tools that read the page without changing it. Everything else in BROWSER_REQUIRED acts on it.
const BROWSER_READ = new Set(['browser_snapshot', 'browser_take_screenshot', 'browser_console_messages', 'browser_network_requests', 'browser_find', 'browser_wait_for', 'browser_evaluate']);
// A page script that assigns, clicks, submits or dispatches changes the page; a plain expression does not.
const PAGE_SCRIPT_WRITE = /(?<![=!<>])=(?![=>])|\.click\(|\.submit\(|dispatchEvent|\.(?:set|append|remove|add)\w*\(|\.(?:focus|blur)\(/;

function classifyBrowser(tool, args) {
  let writes = !BROWSER_READ.has(tool);
  if (tool === 'browser_evaluate') writes = PAGE_SCRIPT_WRITE.test(String(args?.function ?? ''));
  if (tool === 'browser_tabs') writes = args?.action !== 'list';
  return { kind: 'browser', writes, reads: [], browserAction: !BROWSER_READ.has(tool) };
}

const DESKTOP_READ = new Set(['Snapshot', 'Screenshot', 'Wait', 'WaitFor', 'ControlStatus', 'DisplayInventory']);

export function classify(tool, args) {
  if (tool in BROWSER_REQUIRED) return classifyBrowser(tool, args);
  if (tool in DESKTOP_REQUIRED) {
    const reads = DESKTOP_READ.has(tool) || (tool === 'Clipboard' && args?.mode === 'get');
    // browserAction marks an action whose repeat is an instruction, not a loop; the same holds for desktop clicks.
    return { kind: 'desktop', writes: !reads, reads: [], browserAction: !reads };
  }
  if (tool === 'apply_patch') {
    const text = typeof args === 'string' ? args : String(args?.input ?? args?.patch ?? '');
    return { kind: 'edit', writes: true, paths: [...text.matchAll(/\*\*\* (?:Update|Add|Delete) File: (.+)/g)].map(m => m[1].trim()), reads: [] };
  }
  if (tool === 'Write' || tool === 'Edit') return { kind: 'edit', writes: true, paths: [args?.file_path], reads: [] };
  if (tool === 'Read') return { kind: 'shell', writes: false, reads: [String(args?.file_path || '').replaceAll('\\', '/')] };
  if (tool === 'file_change') return { kind: 'edit', writes: true, reads: [] };
  const cmd = commandText(args);
  if (!cmd) return { kind: 'other', writes: false, reads: [] };
  const writes = WRITE.test(cmd);
  const reads = !writes && READ.test(cmd) ? [...new Set([...cmd.matchAll(PATH)].map(m => m[0].replaceAll('\\', '/').replace(/^\.\//, '')).filter(p => p !== 'console.log'))] : [];
  return { kind: 'shell', writes, reads };
}

// result: the full tool output, used only to tell identical calls with different results apart.
export function normalizeCall({ name, rawArgs, args, output, result }) {
  const tool = shortName(name);
  let parsed = args;
  let reason = null;
  if (parsed === undefined && rawArgs !== undefined) {
    if (typeof rawArgs === 'string') {
      try { parsed = rawArgs.trim() === '' ? {} : JSON.parse(rawArgs); } catch { parsed = null; reason = 'bad_json'; }
    } else parsed = rawArgs;
  }
  const freeform = tool === 'apply_patch' && typeof parsed === 'string';
  if (!reason && !freeform && (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))) reason = 'not_object';
  if (!reason && !(tool in REQUIRED)) reason = 'unknown_tool';
  if (!reason && !freeform) {
    for (const need of REQUIRED[tool]) {
      const options = Array.isArray(need) ? need : [need];
      if (!options.some(k => parsed[k] !== undefined && parsed[k] !== '')) { reason = 'missing:' + options[0]; break; }
    }
  }
  if (!reason && output && REJECTED_OUTPUT.test(String(output).slice(0, 400))) reason = 'rejected_by_codex';
  if (!reason && output && REFUSED_OUTPUT.test(String(output).slice(0, 400))) reason = 'refused_permission';
  const info = classify(tool, parsed);
  // Claude Code adds a free-text description to shell calls. Without it, a repeated command still counts as a repeat.
  const identity = (tool === 'Bash' || tool === 'PowerShell') && parsed && typeof parsed === 'object' ? { ...parsed, description: undefined } : parsed;
  // Codex shell output starts with a chunk id and wall time that differ on every call; only the text after "Output:" is the result.
  const sig = String(result ?? output ?? '').replace(/^[\s\S]*?\nOutput:\n/, '');
  return {
    tool, rawName: name, args: parsed, valid: !reason, reason, ...info,
    outSig: result === undefined && output === undefined ? undefined : sha256(sig.slice(0, 4000)).slice(0, 8),
    key: tool + ':' + (typeof identity === 'string' ? identity : canonical(identity ?? rawArgs ?? null))
  };
}

const emptyTrace = () => ({ threadId: null, text: '', calls: [], compactions: 0, usage: null, error: null });

export function fromEvents(events) {
  const t = emptyTrace();
  const texts = [];
  for (const ev of events) {
    if (ev.type === 'thread.started') t.threadId = ev.thread_id;
    if (/compact/i.test(ev.type || '') || /compact/i.test(ev.item?.type || '')) {
      if (ev.type !== 'item.started') t.compactions++;
    }
    if (ev.type === 'turn.completed' && ev.usage) {
      const u = t.usage ??= { input: 0, output: 0, cached: 0 };
      u.input += ev.usage.input_tokens || 0; u.output += ev.usage.output_tokens || 0; u.cached += ev.usage.cached_input_tokens || 0;
    }
    if (ev.type === 'turn.failed') t.error = ev.error?.message || 'turn.failed';
    if (ev.type === 'error' && !t.error) t.error = ev.message || 'error';
    if (ev.type !== 'item.completed' || !ev.item) continue;
    const item = ev.item;
    if (item.type === 'agent_message') texts.push(item.text || '');
    else if (item.type === 'command_execution') t.calls.push(normalizeCall({ name: 'shell', args: { command: item.command }, output: item.aggregated_output }));
    else if (item.type === 'mcp_tool_call') t.calls.push(normalizeCall({ name: item.tool, args: item.arguments ?? {}, output: item.error?.message }));
    else if (item.type === 'file_change') t.calls.push(normalizeCall({ name: 'file_change', args: { changes: item.changes } }));
    else if (item.type === 'web_search') t.calls.push(normalizeCall({ name: 'web_search', args: { query: item.query } }));
  }
  t.text = texts.join('\n\n');
  return t;
}

export function fromRollout(entries) {
  const t = emptyTrace();
  const outputs = new Map();
  for (const e of entries) {
    const p = e.payload || {};
    if (/_output$/.test(p.type || '') && p.call_id) outputs.set(p.call_id, typeof p.output === 'string' ? p.output : JSON.stringify(p.output));
  }
  let lastText = '', afterCompaction = false;
  for (const e of entries) {
    const p = e.payload || {};
    if (e.type === 'compacted') { t.compactions++; afterCompaction = true; }
    else if (e.type === 'event_msg' && p.type === 'token_count' && p.info?.last_token_usage) {
      const u = t.usage ??= { input: 0, output: 0, cached: 0, requests: [], afterCompaction: [] };
      const reqIn = p.info.last_token_usage.input_tokens || 0;
      if (reqIn > 0) { u.requests.push(reqIn); if (afterCompaction) u.afterCompaction.push(reqIn); afterCompaction = false; }
      u.input += p.info.last_token_usage.input_tokens || 0;
      u.output += p.info.last_token_usage.output_tokens || 0;
      u.cached += p.info.last_token_usage.cached_input_tokens || 0;
    } else if (e.type === 'response_item') {
      if (p.type === 'function_call') {
        t.calls.push(normalizeCall({ name: p.namespace ? `${p.namespace}__${p.name}` : p.name, rawArgs: p.arguments, output: outputs.get(p.call_id), result: outputs.get(p.call_id) }));
      } else if (p.type === 'custom_tool_call') {
        t.calls.push(normalizeCall({ name: p.name, args: p.input ?? '', output: outputs.get(p.call_id), result: outputs.get(p.call_id) }));
      } else if (p.type === 'local_shell_call') {
        t.calls.push(normalizeCall({ name: 'local_shell', args: { command: p.action?.command }, output: outputs.get(p.call_id), result: outputs.get(p.call_id) }));
      } else if (p.type === 'message' && p.role === 'assistant') {
        const text = (p.content || []).filter(c => c.type === 'output_text').map(c => c.text).join('');
        if (text) lastText = text;
      }
    }
  }
  t.text = lastText;
  return t;
}

export const parseEvents = text => parseJsonl(text);

// Rollout is exact about call arguments, compactions and per-request tokens; events carry timing and errors.
// `turn.completed` usage on `exec resume` is the whole thread's running total, so the rollout slice wins.
export function mergeTraces(events, rollout) {
  if (!rollout) return events;
  return {
    ...events,
    text: events.text || rollout.text,
    calls: rollout.calls.length >= events.calls.length ? rollout.calls : events.calls,
    compactions: Math.max(events.compactions, rollout.compactions),
    usage: rollout.usage || events.usage
  };
}

// Claude Code stream-json (--output-format stream-json --verbose). Tool results arrive in later user messages.
export function fromClaudeEvents(events) {
  const t = emptyTrace();
  const results = new Map();
  for (const ev of events) {
    if (ev.type === 'user' && Array.isArray(ev.message?.content)) {
      for (const b of ev.message.content) {
        if (b.type === 'tool_result') results.set(b.tool_use_id, { error: b.is_error, text: typeof b.content === 'string' ? b.content : JSON.stringify(b.content) });
      }
    }
  }
  const texts = [];
  const requests = new Map(); // one entry per model request; a message arrives as several events with the same id
  for (const ev of events) {
    if (ev.type === 'system' && ev.subtype === 'init') t.threadId = ev.session_id;
    else if (ev.type === 'system' && ev.subtype === 'compact_boundary') t.compactions++;
    else if (ev.type === 'assistant') {
      const mu = ev.message?.usage;
      const size = mu ? (mu.input_tokens || 0) + (mu.cache_read_input_tokens || 0) + (mu.cache_creation_input_tokens || 0) : 0;
      if (size > 0) requests.set(ev.message.id, size);
      for (const b of ev.message?.content || []) {
        if (b.type === 'text') texts.push(b.text);
        if (b.type === 'tool_use') {
          const r = results.get(b.id);
          t.calls.push(normalizeCall({ name: b.name, args: b.input ?? {}, output: r?.error ? r.text : undefined, result: r?.text }));
        }
      }
    } else if (ev.type === 'result') {
      t.threadId = ev.session_id || t.threadId;
      const u = ev.usage || {};
      t.usage = { input: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), output: u.output_tokens || 0, cached: u.cache_read_input_tokens || 0 };
      t.costUsd = ev.total_cost_usd ?? null;
      if (ev.is_error) t.error = String(ev.result || ev.subtype || 'error').slice(0, 300);
      if (typeof ev.result === 'string') t.resultText = ev.result;
    }
  }
  if (t.usage && requests.size) t.usage.requests = [...requests.values()];
  t.text = t.resultText ?? texts.join('\n\n');
  return t;
}
