#!/usr/bin/env node
// Codex hook for the state-file experiment. Usage in hooks.json: node state-hook.cjs <Event>
// Events (Codex 0.177.4, input fields from the schemas inside codex.exe):
//   UserPromptSubmit  append the user's message, word for word, to .agent/REQUESTS.log; start a turn counter
//   PostToolUse       count tool calls in the turn
//   Stop              if the turn made many tool calls and .agent/STATE.md was not touched, send the model back once
//   SessionStart      (source startup|resume|compact|clear) add STATE.md and the last requests to the context
// PostCompact cannot add context (its output has only systemMessage), so re-injection hangs on SessionStart with
// source "compact", which Codex fires after a compaction. Any error exits 0: a hook must never break a run.
const fs = require('fs');
const path = require('path');

const MIN_TOOLS = Number(process.env.STATE_HOOK_MIN_TOOLS || 8);
const STATE_CAP = Number(process.env.STATE_HOOK_STATE_CHARS || 3200); // about 800 tokens
const REQUESTS_CAP = 1600;
const KEEP_REQUESTS = 5;

const SEP = '\n=====\n';
const STOP_REASON = 'Before finishing, write .agent/STATE.md (10 lines at most): GOAL in the user\'s words, '
  + 'CONSTRAINTS (latest values only), DECISIONS, DONE (with evidence), FAILED (do not retry), NEXT. '
  + 'Then give your final answer.';

function read(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
}

function paths(cwd) {
  const dir = path.join(cwd, '.agent');
  return { dir, state: path.join(dir, 'STATE.md'), requests: path.join(dir, 'REQUESTS.log'), turn: path.join(dir, '.turn.json') };
}

function lastRequests(text) {
  if (!text) return '';
  const entries = text.split(SEP).filter(Boolean).slice(-KEEP_REQUESTS).join(SEP);
  return entries.length > REQUESTS_CAP ? entries.slice(-REQUESTS_CAP) : entries;
}

function handle(event, input) {
  const p = paths(input.cwd || process.cwd());
  if (event === 'UserPromptSubmit') {
    if (!input.prompt) return null;
    fs.mkdirSync(p.dir, { recursive: true });
    fs.appendFileSync(p.requests, `${new Date().toISOString()}\n${input.prompt}${SEP}`);
    fs.writeFileSync(p.turn, JSON.stringify({ start: Date.now(), tools: 0 }));
    return null;
  }
  if (event === 'PostToolUse') {
    const turn = JSON.parse(read(p.turn) || '{"start":0,"tools":0}');
    turn.tools += 1;
    if (fs.existsSync(p.dir)) fs.writeFileSync(p.turn, JSON.stringify(turn));
    return null;
  }
  if (event === 'Stop') {
    if (input.stop_hook_active) return null;
    const turn = JSON.parse(read(p.turn) || '{"start":0,"tools":0}');
    if (turn.tools < MIN_TOOLS) return null;
    let touched = false;
    try { touched = fs.statSync(p.state).mtimeMs >= turn.start; } catch { /* no STATE.md yet */ }
    return touched ? null : { decision: 'block', reason: STOP_REASON };
  }
  if (event === 'SessionStart') {
    const state = read(p.state);
    const requests = lastRequests(read(p.requests));
    if (!state && !requests) return null;
    const parts = [`Saved task state, re-added after ${input.source || 'start'}. It outranks your memory of earlier turns.`];
    if (state) parts.push(`.agent/STATE.md:\n${state.trim().slice(0, STATE_CAP)}`);
    if (requests) parts.push(`Last user requests, verbatim (.agent/REQUESTS.log):\n${requests.trim()}`);
    return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: parts.join('\n\n') } };
  }
  return null;
}

let raw = '';
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', () => {
  try {
    const out = handle(process.argv[2], JSON.parse(raw || '{}'));
    if (out) process.stdout.write(JSON.stringify(out));
  } catch { /* never break the run */ }
});
