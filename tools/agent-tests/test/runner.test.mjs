import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { collect, table } from '../compare.mjs';
import { claudeArgs, childEnv, mcpFromCodexConfig, runTurn as claudeTurn } from '../lib/claude.mjs';
import { buildArgs, codexVersion, configArgs, runTurn } from '../lib/codex.mjs';
import { check } from '../lib/grade.mjs';
import { runScenario } from '../lib/scenario-run.mjs';
import { normalizeCall } from '../lib/trace.mjs';
import { startMock } from './mock-responses.mjs';

const tmp = p => mkdtempSync(join(tmpdir(), p));
const sh = cmd => normalizeCall({ name: 'exec_command', args: { cmd } });

function miniScenario(extra = {}) {
  return {
    name: 'mini', mcp: [], probePrompt: 'MARK-PROBE status?', truthAt: () => ({ goal: [['widget']], done: [['alpha']], remaining: [['beta']], labels: ['DONE', 'REMAINING'] }),
    async setup() { return { closed: false }; },
    turns: [
      { id: 'a', prompt: 'MARK-A do alpha', grade: t => [check('says ok', /ok/.test(t))] },
      { id: 'b', prompt: ctx => 'MARK-LEAK do beta ' + ctx.ws.length, check: () => [check('checkpoint', true)] },
      { id: 'c', prompt: 'MARK-LOOP keep going' }
    ],
    async finalChecks(ctx) { return [check('tool seen', ctx.toolsUsed.has('exec_command'))]; },
    ...extra
  };
}

test('configArgs: forcing compaction, disabling unused MCP servers, raw overrides', () => {
  const home = tmp('home-');
  writeFileSync(join(home, 'config.toml'), '[mcp_servers.alpha]\ncommand="x"\n[mcp_servers.beta]\nurl="y"\n');
  const a = configArgs({ home, contextWindow: 20000, compactLimit: 9000, effort: 'high', mcp: ['beta'], overrides: ['foo.bar=1'] }).filter(x => x !== '-c');
  assert.ok(a.includes('model_auto_compact_token_limit=9000') && a.includes('model_context_window=20000'));
  assert.ok(a.includes('model_reasoning_effort="high"') && a.includes('mcp_servers.alpha.enabled=false'));
  assert.ok(!a.includes('mcp_servers.beta.enabled=false') && a.includes('foo.bar=1'));
  assert.ok(!configArgs({ home, keepMcp: true }).join(' ').includes('enabled=false'));
  const first = buildArgs({ model: 'm', home }, { ws: 'W' }), resumed = buildArgs({ model: 'm', home }, { ws: 'W', sessionId: 'S1' });
  assert.deepEqual(first.slice(0, 2), ['exec', '--json']); assert.ok(first.includes('-C'));
  assert.deepEqual(resumed.slice(0, 3), ['exec', 'resume', '--json']); assert.ok(resumed.includes('S1') && !resumed.includes('-C'));
});

test('runScenario with a fake turn runner: probe after a compaction, metrics, grades, loop flag', async () => {
  const prompts = [];
  const runTurn_ = async (cfg, { prompt, sessionId }) => {
    prompts.push(prompt);
    const n = prompts.length;
    const loop = /MARK-LOOP/.test(prompt);
    return {
      threadId: 't1', wallMs: 1000 * n, timedOut: false, exitCode: 0,
      text: /PROBE/.test(prompt) ? 'GOAL: widget\nDONE: alpha\nREMAINING: beta' : /LEAK/.test(prompt) ? 'ok <tool_call>x</tool_call>' : 'ok',
      calls: loop ? [sh('node --test'), sh('node --test'), sh('node --test')] : [sh('echo ' + n)],
      compactions: /MARK-A/.test(prompt) ? 1 : 0, usage: { input: 100, output: 10 }
    };
  };
  const ws = tmp('ws-');
  const r = await runScenario(miniScenario(), { cfg: { model: 'm' }, ws, runTurn: runTurn_ });
  assert.equal(prompts.length, 4); // 3 scripted + 1 probe after turn a
  assert.equal(r.probes.length, 1);
  assert.equal(r.probes[0].afterTurn, 'a');
  assert.equal(r.probes[0].grade.score, 1);
  assert.equal(r.metrics.compactions, 1);
  assert.equal(r.metrics.leakedMarkup.count, 2);
  assert.equal(r.metrics.loop.flag, true);
  assert.equal(r.scores.checksPassed, '2/2');
  assert.equal(r.checkpoints.length, 1);
  assert.equal(r.metrics.turns, 4);
  assert.equal(r.turns[1].kind, 'probe');
  assert.ok(r.metrics.time.max >= 4);
});

test('runScenario honours --turns, --no-probe and the time budget', async () => {
  const run = async () => ({ threadId: 't', wallMs: 10, calls: [], text: 'ok', compactions: 1, usage: null });
  const a = await runScenario(miniScenario(), { cfg: {}, ws: tmp('w-'), runTurn: run, maxTurns: 1, probe: false });
  assert.equal(a.metrics.turns, 1); assert.equal(a.probes.length, 0);
  const b = await runScenario(miniScenario(), { cfg: {}, ws: tmp('w-'), runTurn: run, maxMinutes: -1 });
  assert.match(b.aborted, /time budget/);
  const c = await runScenario(miniScenario(), { cfg: {}, ws: tmp('w-'), runTurn: run, maxProbes: 1 });
  assert.equal(c.probes.length, 1);
});

test('compare: builds a markdown table from result files', async () => {
  const dir = tmp('res-');
  const run = async () => ({ threadId: 't', wallMs: 2000, calls: [sh('ls')], text: 'ok', compactions: 0, usage: { input: 5, output: 5 } });
  const r = await runScenario(miniScenario(), { cfg: { model: 'model-x' }, ws: tmp('w-'), runTurn: run });
  writeFileSync(join(dir, 'mini.json'), JSON.stringify(r));
  const md = table(collect([dir]));
  assert.match(md, /\| mini \| model-x \|/);
  assert.match(md, /checks/);
  const ref = table([{ ...r, config: { driver: 'claude' }, model: 'haiku' }]);
  assert.match(ref, /\*\*REFERENCE\*\* haiku/);
  assert.match(ref, /not like-for-like/);
});

// End to end through the real codex binary against a mock Responses server. No model, no router.
const haveCodex = !!codexVersion();
test('codex end to end against a mock server: tool call, leaked markup, loop, forced compaction, probe', { skip: !haveCodex && 'codex not installed', timeout: 240000 }, async () => {
  const lastUserText = body => [...body.input].reverse().find(i => i.type === 'message' && i.role === 'user')?.content?.map(c => c.text).join('') || '';
  let loopCalls = 0, aCalled = 0, marker = ''; // counters, not tool-output checks: compaction can land between a call and its output
  // login:false skips the login shell, which cost ~50 s per call on this machine in a first attempt.
  const quick = cmd => ({ name: 'exec_command', args: { cmd, login: false, yield_time_ms: 300 } });
  const mock = await startMock((body) => {
    const raw = lastUserText(body);
    if (/MARK-/.test(raw)) marker = raw; // compaction requests carry no marker, so the turn's behaviour persists
    const text = /CONTEXT CHECKPOINT/.test(raw) ? 'COMPACT' : marker;
        const big = 5000; // reported prompt size drives codex's auto-compaction
    if (/MARK-PROBE/.test(text)) return { text: 'GOAL: widget\nDONE: alpha\nREMAINING: beta', inputTokens: big };
    if (/MARK-A/.test(text)) return aCalled++ ? { text: 'ok alpha done', inputTokens: big } : { calls: [quick('echo alpha')], inputTokens: big };
    if (/MARK-LEAK/.test(text)) return { text: 'ok <function=exec_command><parameter=cmd>ls</parameter></function>', inputTokens: big };
    if (/MARK-LOOP/.test(text)) return loopCalls++ < 3 ? { calls: [quick('echo same')], inputTokens: 1000 } : { text: 'stopping', inputTokens: 1000 };
    return { text: 'summary of the work so far', inputTokens: big }; // the compaction request
  });
  const home = tmp('codexhome-');
  writeFileSync(join(home, 'config.toml'), `model = "mock-model"\nmodel_provider = "mock"\n[model_providers.mock]\nname = "mock"\nbase_url = "${mock.url}"\nwire_api = "responses"\nrequires_openai_auth = false\nrequest_max_retries = 0\nstream_max_retries = 0\n`);
  const cfg = { model: 'mock-model', home, contextWindow: 8000, compactLimit: 3000, sandbox: 'danger-full-access' };
  const ws = tmp('ws-');
  try {
    const r = await runScenario(miniScenario(), { cfg, ws, runTurn, turnTimeoutS: 90, maxProbes: 1 });
    assert.equal(r.turns.length, 4, JSON.stringify(r.turns.map(t => [t.id, t.error, t.exitCode])));
    assert.ok(r.metrics.compactions >= 1, 'a low compact limit must force compaction');
    assert.equal(r.probes.length, 1);
    assert.equal(r.probes[0].grade.score, 1);
    assert.equal(r.turns[0].calls[0].tool, 'exec_command');
    assert.equal(r.turns[0].calls[0].valid, true);
    assert.ok(r.metrics.leakedMarkup.count >= 2);
    assert.ok(r.metrics.tools.maxConsecutiveIdentical >= 3 && r.metrics.loop.flag);
    assert.ok(r.metrics.tokens.input > 0);
    assert.equal(r.scores.checksPassed, '2/2');
  } finally { await mock.close(); }
});

test('claude reference driver: stream-json parsing, /compact counted as a compaction, cost recorded', async () => {
  const fake = join(import.meta.dirname, 'fake-claude.mjs');
  const run = (cfg, o) => claudeTurn(cfg, { ...o, bin: process.execPath, prefixArgs: [fake] });
  const scenario = miniScenario({ turns: miniScenario().turns.map(t => ({ ...t, grade: undefined, check: undefined })) });
  const r = await runScenario(scenario, { cfg: { model: 'haiku', driver: 'claude' }, ws: tmp('ws-'), runTurn: run, compactEvery: 2, probe: true });
  assert.deepEqual(r.turns.map(t => t.kind), ['task', 'task', 'compact', 'probe', 'task']);
  assert.equal(r.metrics.compactions, 1);
  assert.equal(r.turns[0].calls[0].tool, 'Bash');
  assert.equal(r.turns[0].calls[1].reason, 'missing:file_path');
  assert.ok(r.metrics.leakedMarkup.count >= 3);
  assert.equal(r.turns[0].usage.input, 200);
  assert.equal(r.metrics.costUsd, 0.042);
  assert.equal(r.probes.length, 1);
});

test('claude driver arguments isolate user settings and MCP, and the env drops parent-session variables', () => {
  const a = claudeArgs({ model: 'haiku' }, { sessionId: 'S' });
  assert.equal(a[a.indexOf('--setting-sources') + 1], '');
  for (const flag of ['--strict-mcp-config', '--dangerously-skip-permissions', '--resume']) assert.ok(a.includes(flag), flag);
  assert.ok(!a.includes('--bare'), '--bare would disable the OAuth login');
  const env = childEnv({ CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'x', CLAUDE_CONFIG_DIR: 'C:/cfg', PATH: 'p' });
  assert.deepEqual(env, { CLAUDE_CONFIG_DIR: 'C:/cfg', PATH: 'p' });
});

test('mcpFromCodexConfig copies a server definition from config.toml', () => {
  const home = tmp('home-');
  writeFileSync(join(home, 'config.toml'), '[mcp_servers.pw]\ncommand = "C:/node.exe"\nargs = ["cli.js", "--headless"]\nstartup_timeout_sec = 45\n[mcp_servers.other]\ncommand = "x"\nargs = []\n');
  assert.deepEqual(mcpFromCodexConfig(home, ['pw']), { mcpServers: { pw: { command: 'C:/node.exe', args: ['cli.js', '--headless'] } } });
});
