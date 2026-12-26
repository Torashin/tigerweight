// Stand-in for the claude CLI: prints scripted stream-json. Used with runTurn's bin/prefixArgs.
import { readFileSync } from 'node:fs';
if (!process.argv.includes('-p')) process.exit(0); // collected as a test file by node --test: do nothing
const prompt = readFileSync(0, 'utf8');
const resume = process.argv.includes('--resume') ? process.argv[process.argv.indexOf('--resume') + 1] : null;
const out = e => console.log(JSON.stringify(e));
const sid = resume || 'sess-1';
out({ type: 'system', subtype: 'init', session_id: sid, tools: [] });
if (prompt.trim() === '/compact') {
  out({ type: 'system', subtype: 'compact_boundary', session_id: sid, compact_metadata: { trigger: 'manual', pre_tokens: 9000, post_tokens: 1000 } });
  out({ type: 'result', subtype: 'success', is_error: false, session_id: sid, result: '', total_cost_usd: 0.002, usage: { input_tokens: 0, output_tokens: 0 } });
} else {
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'echo hi' } }, { type: 'tool_use', id: 't2', name: 'Read', input: {} }] } });
  out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2', is_error: true, content: 'InputValidationError: file_path missing' }] } });
  out({ type: 'assistant', message: { content: [{ type: 'text', text: 'ok <tool_call>' }] } });
  out({ type: 'result', subtype: 'success', is_error: false, session_id: sid, result: 'ok <tool_call>', total_cost_usd: 0.01, usage: { input_tokens: 10, cache_read_input_tokens: 90, cache_creation_input_tokens: 100, output_tokens: 7 } });
}
