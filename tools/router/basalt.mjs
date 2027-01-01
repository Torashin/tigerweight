import { spawn } from 'node:child_process';
import { open } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export function createBasalt({ upstream, models, basalt }, fetchFn = fetch, spawnFn = spawn) {
  const [model] = Object.keys(models);
  const { executable, pack, context, idleSeconds = 600, args = [] } = basalt;
  if (Object.keys(models).length !== 1 || !executable || !pack || !Number.isInteger(context) || context < 1) {
    throw new Error('Basalt needs one model, an executable, a pack and a positive context size');
  }

  if (!Number.isInteger(idleSeconds) || idleSeconds < 0 || !Array.isArray(args)
      || args.some(arg => typeof arg !== 'string' || /^--(host|port|alias|max-context|idle-unload|lazy)(=|$)/.test(arg))) {
    throw new Error('Use a non-negative idleSeconds and extra serve arguments only');
  }

  async function health(starting = false) {
    let response;
    try {
      response = await fetchFn(upstream + '/health', { signal: AbortSignal.timeout(3000) });
    } catch (error) {
      if (error.cause?.code === 'ECONNREFUSED') return null;
      throw error;
    }
    if (starting && response.status === 503) {
      await response.body?.cancel();
      return null;
    }
    if (!response.ok) throw new Error('Basalt health HTTP ' + response.status);
    const info = await response.json();
    if (info.service !== 'basalt' || info.model !== model || info.max_context !== context) {
      throw new Error('Unexpected engine, model or context at ' + upstream);
    }
    return info;
  }

  async function start() {
    if (await health()) return;
    const command = ['serve', pack, '--host', '127.0.0.1', '--port', new URL(upstream).port,
      '--alias', model, '--max-context', String(context), '--lazy', '--idle-unload', String(idleSeconds), ...args];
    const log = await open(basalt.log ?? 'basalt.log', 'a');
    let child;
    let failure;
    try {
      child = spawnFn(executable, command, { cwd: path.dirname(path.dirname(executable)),
        windowsHide: true, stdio: ['ignore', log.fd, log.fd] });
      child.once('error', error => { failure = error; });
      child.unref();
    } finally {
      await log.close();
    }
    try {
      for (let i = 0; i < 120; i++) {
        await delay(250);
        if (failure) throw failure;
        if (child.exitCode !== null || child.signalCode) throw new Error('Basalt exited during startup. Check its log.');
        if (await health(true)) return;
      }
      throw new Error('Basalt startup timed out');
    } catch (error) {
      if (!failure && child.exitCode === null && !child.signalCode) child.kill();
      throw error;
    }
  }

  async function control(action) {
    const before = await health();
    if (action === 'unload' && !before?.loaded && !before?.loading) return;
    if (!before) throw new Error('Basalt stopped before load');
    const response = await fetchFn(upstream + '/v1/' + action, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      signal: AbortSignal.timeout(120000),
    });
    if (!response.ok) throw new Error('Basalt ' + action + ' HTTP ' + response.status);
    await response.json();
    if ((await health())?.loaded !== (action === 'load')) throw new Error('Basalt did not ' + action);
  }

  return { profile: models[model], health, start, control };
}
