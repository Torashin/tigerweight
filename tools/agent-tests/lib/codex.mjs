import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fromEvents, fromRollout, mergeTraces, parseEvents } from './trace.mjs';
import { parseJsonl } from './util.mjs';

export const DEFAULT_HOME = process.env.CODEX_HOME || join(homedir(), '.codex');
const toml = v => typeof v === 'string' ? JSON.stringify(v) : String(v);

// Names of [mcp_servers.X] tables, so unneeded servers can be switched off per run.
export function mcpServerNames(home) {
  const file = join(home, 'config.toml');
  if (!existsSync(file)) return [];
  return [...readFileSync(file, 'utf8').matchAll(/^\[mcp_servers\.([\w-]+)\]/gm)].map(m => m[1]);
}

// cfg: { model, home, effort, compactLimit, contextWindow, baseUrl, provider, sandbox, mcp, keepMcp, overrides[] }
export function configArgs(cfg) {
  const kv = [];
  if (cfg.provider) kv.push(['model_provider', cfg.provider]);
  if (cfg.baseUrl) kv.push([`model_providers.${cfg.provider || 'strata'}.base_url`, cfg.baseUrl]);
  if (cfg.effort) kv.push(['model_reasoning_effort', cfg.effort]);
  if (cfg.contextWindow) kv.push(['model_context_window', cfg.contextWindow]);
  if (cfg.compactLimit) kv.push(['model_auto_compact_token_limit', cfg.compactLimit]);
  kv.push(['sandbox_mode', cfg.sandbox || 'workspace-write']);
  // Without this key the Windows workspace-write sandbox rejects every shell call ("blocked by policy").
  if (process.platform === 'win32') kv.push(['windows.sandbox', 'unelevated']);
  kv.push(['features.apps', false]); // drops the cloud app catalogue from the prompt: about 1.7k tokens, no use to a local model
  kv.push(['approval_policy', 'never']); // no human is present to approve
  if (!cfg.keepMcp) {
    for (const name of mcpServerNames(cfg.home || DEFAULT_HOME)) {
      if (!(cfg.mcp || []).includes(name)) kv.push([`mcp_servers.${name}.enabled`, false]);
    }
  }
  const args = [];
  for (const [k, v] of kv) args.push('-c', `${k}=${toml(v)}`);
  for (const raw of cfg.overrides || []) args.push('-c', raw);
  return args;
}

export function buildArgs(cfg, { sessionId, ws, outFile }) {
  const common = ['--json', '--skip-git-repo-check', ...(outFile ? ['-o', outFile] : [])];
  const model = cfg.model ? ['-m', cfg.model] : [];
  const head = sessionId ? ['exec', 'resume', ...common, ...model, ...configArgs(cfg), sessionId, '-']
    : ['exec', ...common, ...model, '-C', ws, ...configArgs(cfg), '-'];
  return head;
}

export function findRollout(home, threadId) {
  const root = join(home, 'sessions');
  if (!threadId || !existsSync(root)) return null;
  for (const name of readdirSync(root, { recursive: true })) {
    if (name.endsWith('.jsonl') && name.includes(threadId)) return join(root, name);
  }
  return null;
}

const rolloutLines = file => file && existsSync(file) ? parseJsonl(readFileSync(file, 'utf8')) : [];

export function killTree(child) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F']);
  else child.kill('SIGKILL');
}

// Feeds the prompt on stdin and kills the whole process tree at the timeout, so a stuck turn cannot hang the run.
export async function runChild(bin, args, { cwd, env, prompt, timeoutMs }) {
  const child = spawn(bin, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let stdout = '', stderr = '', timedOut = false;
  child.stdout.on('data', d => { stdout += d; });
  child.stderr.on('data', d => { stderr += d; });
  child.stdin.on('error', () => {});
  child.stdin.end(prompt);
  const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutMs);
  const exitCode = await new Promise(resolve => {
    child.on('close', code => resolve(code));
    child.on('error', err => { stderr += String(err); resolve(-1); });
  });
  clearTimeout(timer);
  return { stdout, stderr, timedOut, exitCode };
}

// Runs one codex exec / exec resume process and returns the parsed trace for this turn only.
export async function runTurn(cfg, { prompt, ws, sessionId, timeoutMs, bin = process.env.CODEX_BIN || 'codex' }) {
  const home = cfg.home || DEFAULT_HOME;
  const before = rolloutLines(findRollout(home, sessionId)).length;
  const args = buildArgs(cfg, { sessionId, ws });
  const started = Date.now();
  const { stdout, stderr, timedOut, exitCode } = await runChild(bin, args, { cwd: ws, env: { ...process.env, CODEX_HOME: home }, prompt, timeoutMs });
  const wallMs = Date.now() - started;
  const raw = parseEvents(stdout);
  const events = fromEvents(raw);
  const eventTypes = {};
  for (const ev of raw) { const k = ev.type + (ev.item ? ':' + ev.item.type : ''); eventTypes[k] = (eventTypes[k] || 0) + 1; }
  const threadId = events.threadId || sessionId;
  const file = findRollout(home, threadId);
  const slice = file ? rolloutLines(file).slice(sessionId ? before : 0) : [];
  const trace = mergeTraces(events, file ? fromRollout(slice) : null);
  return { ...trace, eventTypes, threadId, wallMs, timedOut, exitCode, stderr: stderr.slice(-2000), rollout: file };
}

export function codexVersion(bin = process.env.CODEX_BIN || 'codex') {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}
