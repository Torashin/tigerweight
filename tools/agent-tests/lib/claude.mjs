// Reference driver: Claude Code in print mode, same turn-runner contract as lib/codex.mjs.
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

export function claudeArgs(cfg, { sessionId, mcpFile }) {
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
export function childEnv(base = process.env) {
  const env = { ...base };
  for (const k of Object.keys(env)) if (/^CLAUDECODE$|^CLAUDE_CODE_(?!USE_|OAUTH)/.test(k) || k === 'CLAUDE_PID' || k === 'CLAUDE_AGENT_SDK_VERSION') delete env[k];
  return env;
}

let mcpDir = null;
function mcpFileFor(cfg) {
  if (!cfg.mcp?.length) return null;
  const servers = mcpFromCodexConfig(cfg.home, cfg.mcp);
  if (!Object.keys(servers.mcpServers).length) return null;
  mcpDir ??= mkdtempSync(join(tmpdir(), 'eval-claude-mcp-'));
  const file = join(mcpDir, `${cfg.mcp.join('+')}.json`);
  writeFileSync(file, JSON.stringify(servers));
  return file;
}

export async function runTurn(cfg, { prompt, ws, sessionId, timeoutMs, bin = process.env.CLAUDE_BIN || 'claude', prefixArgs = [] }) {
  const args = [...prefixArgs, ...claudeArgs(cfg, { sessionId, mcpFile: mcpFileFor(cfg) })];
  const started = Date.now();
  const { stdout, stderr, timedOut, exitCode } = await runChild(bin, args, { cwd: ws, env: childEnv(), prompt, timeoutMs });
  const trace = fromClaudeEvents(parseJsonl(stdout));
  return { ...trace, threadId: trace.threadId || sessionId, wallMs: Date.now() - started, timedOut, exitCode, stderr: stderr.slice(-2000) };
}
