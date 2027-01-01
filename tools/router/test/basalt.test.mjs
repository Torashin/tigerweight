import { samplerScript } from '../gpu-counters.mjs';
import { createVramGuard } from '../vram-guard.mjs';
import { loadGuardConfig } from '../guard-config.mjs';
import { devNull } from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBasalt } from '../basalt.mjs';
import { parseSettings } from '../settings.mjs';

const config = parseSettings({ models: { qwen: 'local' }, enginePort: 8080,
  basalt: { executable: 'basalt.exe', pack: 'local.basalt', context: 131072 } });
const info = { model: 'qwen', max_context: 131072, loaded: false, service: 'basalt' };

test('a lazy listener can serve requests and unload is idempotent', async () => {
  const urls = [];
  let loaded = false;
  const engine = createBasalt(config, async (url, options) => {
    urls.push(url);
    if (options.method === 'POST') {
      assert.equal(options.headers['Content-Type'], 'application/json');
      loaded = url.endsWith('/load');
    }
    return Response.json({ ...info, loaded });
  });
  await engine.start();
  await engine.control('load');
  await engine.control('unload');
  await engine.control('unload');
  assert.deepEqual(urls.filter(url => url.includes('/v1/')), ['http://127.0.0.1:8080/v1/load', 'http://127.0.0.1:8080/v1/unload']);
});

test('refuse a wrong context and surface control failures', async () => {
  assert.throws(() => createBasalt({ ...config, models: { a: 'a', b: 'b' } }), /one model/);
  await assert.rejects(createBasalt(config, async () => Response.json({ ...info, max_context: 65536 })).start(), /Unexpected/);
  const engine = createBasalt(config, async url => url.endsWith('/health') ? Response.json(info) : new Response(null, { status: 409 }));
  await assert.rejects(engine.control('load'), /409/);
});

test('only connection refusal means the listener is absent', async () => {
  const offline = createBasalt(config, async () => { throw new Error('offline', { cause: { code: 'ECONNREFUSED' } }); });
  assert.equal(await offline.health(), null);
  await assert.rejects(createBasalt(config, async () => { throw new Error('timeout'); }).health(), /timeout/);
});

test('a 503 is transient only during owned startup', async () => {
  const engine = createBasalt(config, async () => new Response('initializing', { status: 503 }));
  assert.equal(await engine.health(true), null);
  await assert.rejects(engine.health(), /503/);
});

test('reject settings that could override the listener and idle policy', () => {
  for (const change of [{ idleSeconds: -1 }, { args: ['--host=0.0.0.0'] }, { args: ['--port', '80'] }]) {
    assert.throws(() => createBasalt({ ...config, basalt: { ...config.basalt, ...change } }), /extra serve/);
  }
});

test('do not issue control requests to a different service or model', async () => {
  for (const patch of [{ service: 'other' }, { model: 'other' }]) {
    const engine = createBasalt(config, async (url, options) => {
      assert.equal(options.method, undefined);
      return Response.json({ ...info, ...patch });
    });
    await assert.rejects(engine.control('unload'), /Unexpected/);
  }
});

test('start on loopback, wait through 503 and leave the lazy listener running', async () => {
  let probes = 0;
  const engine = createBasalt({ ...config, basalt: { ...config.basalt, log: devNull } }, async () => {
    if (++probes === 1) throw new Error('offline', { cause: { code: 'ECONNREFUSED' } });
    return probes === 2 ? new Response(null, { status: 503 }) : Response.json(info);
  }, (exe, args, options) => {
    assert.equal(exe, 'basalt.exe');
    assert.equal(options.windowsHide, true);
    assert.deepEqual(args, ['serve', 'local.basalt', '--host', '127.0.0.1', '--port', '8080',
      '--alias', 'qwen', '--max-context', '131072', '--lazy', '--idle-unload', '600']);
    return { exitCode: null, once() {}, unref() {} };
  });
  await engine.start();
  assert.equal(probes, 3);
});

test('a 200 response alone does not prove that loading succeeded', async () => {
  const engine = createBasalt(config, async () => Response.json(info));
  await assert.rejects(engine.control('load'), /did not load/);
});

test('only the selected backend contributes engine counters', () => {
  assert.match(samplerScript(3), /strata-q4-lite/);
  assert.doesNotMatch(samplerScript(3), /basalt/);
  assert.match(samplerScript(3, 42, true), /Get-Process -Name 'basalt'/);
  assert.doesNotMatch(samplerScript(3, 42, true), /strata/i);
});

test('status follows a surviving Basalt listener through idle unload and exit', async () => {
  let current = { ...info, loaded: true };
  const router = {
    activeProfile: () => null, modelOf: () => 'qwen', log: async () => {},
    basalt: { profile: 'local', health: async () => current },
  };
  const guard = createVramGuard({
    router, cfg: loadGuardConfig({ ROUTER_CHAT_COMMANDS: '1' }),
    startSampler: () => null,
  });
  assert.match(await guard.runCommand('/status'), /Loaded: qwen/);
  current = info;
  assert.match(await guard.runCommand('/status'), /Loaded: none/);
  current = null;
  assert.match(await guard.runCommand('/status'), /Loaded: none/);
});
