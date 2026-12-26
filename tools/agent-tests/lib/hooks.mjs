import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

// Codex 0.177.4 runs a hook only after it is trusted, and `codex exec` cannot ask. `-c hooks.<Event>=[...]` defines
// session hooks and `-c hooks.state={"<key>"={trusted_hash="<hash>"}}` trusts them; the hash comes from the app
// server's hooks/list, so the runner asks it once per run instead of editing the live profile.

export function toml(value) {
  if (Array.isArray(value)) return `[${value.map(toml).join(', ')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).map(([k, v]) => `${JSON.stringify(k)} = ${toml(v)}`).join(', ')}}`;
  return JSON.stringify(value);
}

// hooks.json in Claude-style layout; "{{KIT}}" becomes the file's folder -> ['hooks.Event=<toml>', ...]
export function hookOverrides(file) {
  const abs = resolve(file);
  const text = readFileSync(abs, 'utf8').replaceAll('{{KIT}}', dirname(abs).replaceAll('\\', '/'));
  return Object.entries(JSON.parse(text).hooks).map(([event, groups]) => `hooks.${event}=${toml(groups)}`);
}

// A home outside the system temp folder (Codex refuses that) that is not the live profile.
function trustHome() {
  const home = join(homedir(), '.codex-eval-hooktrust');
  mkdirSync(home, { recursive: true });
  if (!existsSync(join(home, 'config.toml'))) writeFileSync(join(home, 'config.toml'), '');
  return home;
}

function listHooks(overrides, bin) {
  const args = ['app-server', ...overrides.flatMap(o => ['-c', o])];
  const child = spawn(bin, args, { env: { ...process.env, CODEX_HOME: trustHome() }, windowsHide: true });
  return new Promise((resolveList, reject) => {
    let buf = '', id = 0;
    const waiting = new Map();
    const timer = setTimeout(() => { child.kill(); reject(new Error('codex app-server did not answer hooks/list in 30 s')); }, 30_000);
    const call = (method, params) => new Promise(r => { id += 1; waiting.set(id, r); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
    child.on('error', reject);
    child.stdout.on('data', chunk => {
      buf += chunk;
      for (let i; (i = buf.indexOf('\n')) >= 0;) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        try { const m = JSON.parse(line); waiting.get(m.id)?.(m); } catch { /* not a response */ }
      }
    });
    (async () => {
      await call('initialize', { clientInfo: { name: 'eval-runner', version: '1' } });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'initialized' }) + '\n');
      const reply = await call('hooks/list', { cwds: [homedir()] });
      clearTimeout(timer);
      child.kill();
      resolveList(reply.result?.data?.[0]?.hooks ?? []);
    })().catch(reject);
  });
}

// -> one `-c` value that trusts every hook the overrides define
export async function trustOverride(overrides, bin = process.env.CODEX_BIN || 'codex') {
  const hooks = await listHooks(overrides, bin);
  if (hooks.length === 0) throw new Error('codex reported no hooks for the given overrides');
  return `hooks.state=${toml(Object.fromEntries(hooks.map(h => [h.key, { trusted_hash: h.currentHash }])))}`;
}

// Copies a folder's contents (for example an AGENTS.md) into the run's workspace.
export function copyWorkspaceFiles(dir, ws) {
  cpSync(resolve(dir), ws, { recursive: true });
}
