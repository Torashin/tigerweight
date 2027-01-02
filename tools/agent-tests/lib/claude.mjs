// Reference driver: Claude Code in print mode, same turn-runner contract as lib/codex.mjs.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_HOME, runChild } from './codex.mjs';
import { fromClaudeEvents } from './trace.mjs';
import { parseJsonl } from './util.mjs';

// Built-ins comparable to Codex's shell and file tools; the rest (cron, worktree, agents) would only add noise.
export const CLAUDE_TOOLS = 'Bash,Read,Write,Edit,Glob,Grep';

// Reads one [mcp_servers.<name>] table from the Codex config so both drivers use the same browser server.
export function mcpFromCodexConfig(home, names) {
  const file = join(home || DEFAULT_HOME, 'config.toml');
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const servers = {};
  for (const name of names) {
    const body = text.match(new RegExp(`^\\[mcp_servers\\.${name}\\]\\r?\\n([\\s\\S]*?)(?=^\\[|(?![\\s\\S]))`, 'm'))?.[1];
    const command = body?.match(/^command\s*=\s*(".*")/m)?.[1];
    const args = body?.match(/^args\s*=\s*(\[.*\])/m)?.[1];
    if (command && args) servers[name] = { command: JSON.parse(command), args: JSON.parse(args) };
  }
  return { mcpServers: servers };
}

// A local settings folder (CLAUDE_CONFIG_DIR) must send every request to a server on this PC, never to a cloud account.
export function localSettings(dir) {
  const s = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8').replace(/^\uFEFF/, ''));
  let host = null;
  try { host = new URL(s.env?.ANTHROPIC_BASE_URL).hostname; } catch {}
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) throw new Error(`${dir}: env.ANTHROPIC_BASE_URL must be a server on this PC`);
  const cloud = Object.keys(s.env).filter(k => /^CLAUDE_CODE_USE_(?!POWERSHELL)/.test(k));
  if (cloud.length) throw new Error(`${dir}: remove ${cloud.join(', ')}, which can send requests elsewhere`);
  return s;
}

// The same servers Claude Code would load from that folder, cut down to the ones the scenario needs.
export function mcpFromClaudeHome(dir, names) {
  const file = join(dir, '.claude.json');
  const all = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).mcpServers || {} : {};
  const missing = names.filter(n => !all[n]);
  if (missing.length) throw new Error(`${file}: no MCP server named ${missing.join(', ')}`);
  return { mcpServers: Object.fromEntries(names.map(n => [n, all[n]])) };
}

export function claudeArgs(cfg, { sessionId, mcpFile }) {
  if (cfg.claudeHome) {
    // The folder's own settings decide the tools and permissions. In print mode anything that would ask is refused.
    const a = ['-p', '--output-format', 'stream-json', '--verbose', '--model', cfg.model, '--setting-sources', 'user', '--strict-mcp-config'];
    if (mcpFile) a.push('--mcp-config', mcpFile);
    if (cfg.instructionsFile) a.push(cfg.replaceInstructions ? '--system-prompt-file' : '--append-system-prompt-file', cfg.instructionsFile);
    if (cfg.effort) a.push('--effort', cfg.effort);
    if (sessionId) a.push('--resume', sessionId);
    return a;
  }
  const a = ['-p', '--output-format', 'stream-json', '--verbose', '--model', cfg.model,
    // No user settings: they carry the harness hooks. Login still works (credentials are not a setting source).
    '--setting-sources', '', '--strict-mcp-config', '--dangerously-skip-permissions',
    '--tools', CLAUDE_TOOLS, '--max-budget-usd', String(cfg.maxBudgetUsd ?? 1.5)];
  if (mcpFile) a.push('--mcp-config', mcpFile);
  if (cfg.instructionsFile) a.push('--append-system-prompt-file', cfg.instructionsFile);
  if (cfg.effort) a.push('--effort', cfg.effort);
  if (sessionId) a.push('--resume', sessionId);
  return a;
}

// Session-identifying variables of the parent Claude Code session must not leak into the child.
export function childEnv(base = process.env, claudeHome = null) {
  const env = { ...base };
  for (const k of Object.keys(env)) if (/^CLAUDECODE$|^CLAUDE_CODE_(?!USE_|OAUTH)/.test(k) || k === 'CLAUDE_PID' || k === 'CLAUDE_AGENT_SDK_VERSION') delete env[k];
  if (claudeHome) {
    // Settings win over the environment, but a cloud login or provider left in it must not be usable at all.
    for (const k of Object.keys(env)) if (/^ANTHROPIC_|^CLAUDE_CODE_/.test(k)) delete env[k];
    Object.assign(env, localSettings(claudeHome).env, { CLAUDE_CONFIG_DIR: claudeHome });
  }
  return env;
}

let mcpDir = null;
function mcpFileFor(cfg) {
  if (!cfg.mcp?.length) return null;
  const servers = cfg.claudeHome ? mcpFromClaudeHome(cfg.claudeHome, cfg.mcp) : mcpFromCodexConfig(cfg.home, cfg.mcp);
  if (!Object.keys(servers.mcpServers).length) return null;
  mcpDir ??= mkdtempSync(join(tmpdir(), 'eval-claude-mcp-'));
  const file = join(mcpDir, `${cfg.mcp.join('+')}.json`);
  writeFileSync(file, JSON.stringify(servers));
  return file;
}

export async function runTurn(cfg, { prompt, ws, sessionId, timeoutMs, bin = process.env.CLAUDE_BIN || 'claude', prefixArgs = [] }) {
  const args = [...prefixArgs, ...claudeArgs(cfg, { sessionId, mcpFile: mcpFileFor(cfg) })];
  const started = Date.now();
  const { stdout, stderr, timedOut, exitCode } = await runChild(bin, args, { cwd: ws, env: childEnv(process.env, cfg.claudeHome), prompt, timeoutMs });
  const trace = fromClaudeEvents(parseJsonl(stdout));
  if (cfg.claudeHome) trace.costUsd = null; // Claude Code prices a local model as if it were a cloud one
  return { ...trace, threadId: trace.threadId || sessionId, wallMs: Date.now() - started, timedOut, exitCode, stderr: stderr.slice(-2000) };
}

export function claudeVersion(bin = process.env.CLAUDE_BIN || 'claude') {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}
