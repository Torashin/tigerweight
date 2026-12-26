import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { loadGuardConfig } from '../guard-config.mjs';
import { parseSampleBlock, samplerScript, startCounterSampler, summarize } from '../gpu-counters.mjs';
import { deriveRunConfig, engineKind, prepareSizedProfile, sizedArg } from '../vram-sizing.mjs';

// Lines from one real sampler block (16 Dec, Qwen4 Compact loaded; machine name replaced). Values are bytes.
const REAL_BLOCK = [
  'proc\t14072\tstrata-q4-lite',
  'ctr\t\\\\pc\\gpu adapter memory(luid_0x00000000_0x00010e32_phys_0)\\dedicated usage\t15463694336',
  'ctr\t\\\\pc\\gpu adapter memory(luid_0x00000000_0x00012780_phys_0)\\dedicated usage\t0',
  'ctr\t\\\\pc\\gpu adapter memory(luid_0x00000000_0x00010e32_phys_0)\\shared usage\t6777298944',
  'ctr\t\\\\pc\\gpu adapter memory(luid_0x00000000_0x00012780_phys_0)\\shared usage\t8192',
  'ctr\t\\\\pc\\gpu process memory(pid_14072_luid_0x00000000_0x00010e32_phys_0)\\dedicated usage\t12236677120',
  'ctr\t\\\\pc\\gpu process memory(pid_14072_luid_0x00000000_0x00010e32_phys_0)\\shared usage\t6381801472',
];

const cfg = loadGuardConfig({ ROUTER_VRAM_SIZE_AT_LOAD: '1' });

test('guard features are all off by default; flags turn each one on', () => {
  const off = loadGuardConfig({});
  assert.equal(off.enabled, false);
  assert.deepEqual([off.sizeAtLoad, off.spillReload, off.cacheRewarm, off.chatCommands], [false, false, false, false]);
  assert.equal(off.marginMiB, 900);
  const on = loadGuardConfig({ ROUTER_VRAM_SPILL_RELOAD: '1', ROUTER_VRAM_MARGIN_MIB: '512', ROUTER_RELOAD_MIN_GAP_S: '60' });
  assert.equal(on.spillReload, true);
  assert.equal(on.needsCounters, true);
  assert.equal(on.marginMiB, 512);
  assert.equal(on.minReloadGapMs, 60_000);
  assert.equal(loadGuardConfig({ ROUTER_VRAM_MARGIN_MIB: 'lots' }).marginMiB, 900);
});

test('a real counter block: engine use is the engine pid on its adapter, others are the rest of the adapter', () => {
  const s = summarize(parseSampleBlock(REAL_BLOCK, 1));
  assert.deepEqual(s, {
    at: 1, adapterDedicatedMiB: 14747, adapterSharedMiB: 6463, engineDedicatedMiB: 11670, engineSharedMiB: 6086,
    othersMiB: 3078, enginePids: [14072],
  });
});

test('with no engine running, the adapter with the most dedicated use is the card and all of it is others', () => {
  const s = summarize(parseSampleBlock(REAL_BLOCK.filter(line => !line.includes('pid_') && !line.startsWith('proc'))));
  assert.equal(s.adapterDedicatedMiB, 14747);
  assert.equal(s.engineDedicatedMiB, 0);
  assert.equal(s.othersMiB, 14747);
  assert.deepEqual(s.enginePids, []);
  assert.equal(summarize(parseSampleBlock([])), null);
});

test('the sampler reads begin/end blocks from one process and next() waits for a later sample', async () => {
  const stdout = new PassThrough();
  const child = Object.assign(new EventEmitter(), { stdout, kill: () => child.emit('exit', 0) });
  const seen = [];
  const sampler = startCounterSampler({ spawnFn: () => child, onSample: s => seen.push(s), restartMs: 60_000 });
  const waiting = sampler.next(1000);
  stdout.write(['begin', ...REAL_BLOCK, 'end', ''].join('\r\n'));
  const s = await waiting;
  assert.equal(s.othersMiB, 3078);
  assert.equal(sampler.latest(), s);
  assert.equal(seen.length, 1);
  assert.equal(await sampler.next(20), null, 'no new sample before the timeout');
  sampler.stop();
  assert.match(samplerScript(3, 42), /while \(Get-Process -Id 42\)/, 'the loop ends with the router');
});

const lite = ['--model', 'm.strata', '--vram-reserve', '5632', '--ram-reserve-mib', '12288'];
const inkling = ['--native', 'i.gguf', '--vram-experts-gb', '7.6', '--vram-reserve-mib', '1536'];
const main = ['--pack', 'p', '--vram-reserve-mib', '1024'];

test('engine kind comes from the profile arguments', () => {
  assert.equal(engineKind(lite).kind, 'lite');
  assert.equal(engineKind(inkling).kind, 'inkling', '--vram-reserve-mib does not make Inkling a lite engine');
  assert.equal(engineKind(main).kind, 'main');
});

test('lite reserve = others + overhead + margin, rounded up to 64 MiB; it reproduces the hand-tuned 5632 at 3660 MiB', () => {
  assert.equal(sizedArg(lite, 3660, cfg).to, '5696');
  assert.equal(sizedArg(lite, 3133, cfg).to, '5184');
  assert.equal(sizedArg(lite, 3660, { ...cfg, marginMiB: 500 }).to, '5312');
  assert.equal(sizedArg(lite, 3660, cfg).from, '5632');
});

test('lite reserve never goes below 4608 MiB, where the engine started spilling its own memory', () => {
  assert.equal(sizedArg(lite, 2400, cfg).to, '4608');
  assert.equal(sizedArg(lite, 1430, cfg).to, '4608');
});

test('inkling experts = card - others - non-expert - margin in GB, rounded down to 0.1, never below 1', () => {
  assert.equal(sizedArg(inkling, 3133, cfg).to, '7.6');
  assert.equal(sizedArg(inkling, 3660, cfg).to, '7.1');
  assert.equal(sizedArg(inkling, 4000, cfg).to, '6.8');
  assert.equal(sizedArg(inkling, 15000, cfg).to, '1.0');
});

test('inkling experts never go above the profile value', () => {
  assert.equal(sizedArg(inkling, 2400, cfg).to, '7.6');
  assert.equal(sizedArg(inkling, 1500, cfg).to, '7.6');
});

test('the main engine is left alone', () => {
  const d = sizedArg(main, 3660, cfg);
  assert.equal(d.to, null);
  assert.equal(d.kind, 'main');
});

test('deriveRunConfig changes the flag in every argument list and leaves the source untouched', () => {
  const source = { exe: 'x', tokenizer: 't', args: [...lite], args_written: [...lite], args_derived: [...lite], port: 8093 };
  const next = deriveRunConfig(source, '--vram-reserve', '6000');
  for (const key of ['args', 'args_written', 'args_derived']) assert.equal(next[key][3], '6000');
  assert.equal(source.args[3], '5632');
  assert.equal(next.port, 8093);
});

function memoryFs(files) {
  return {
    files,
    readFile: async file => {
      if (!(file in files)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return files[file];
    },
    writeFile: async (file, text) => { files[file] = text; },
    mkdir: async () => {},
  };
}

test('prepareSizedProfile writes the derived config, saves "<name>-sized" once and returns it', async () => {
  const fs = memoryFs({
    [`P${'\\'}coding-qwen4.json`]: JSON.stringify({ id: 'coding-qwen4', source_config: 'S.json' }),
    'S.json': `﻿${JSON.stringify({ exe: 'x', tokenizer: 't', args: lite })}`,
  });
  const calls = [];
  const io = { profilesDir: 'P', sizedDir: 'D', strata: async args => { calls.push(args); fs.files['P\\coding-qwen4-sized.json'] = '{}'; } };
  const first = await prepareSizedProfile('coding-qwen4', 3660, cfg, io, fs);
  assert.equal(first.runtime, 'coding-qwen4-sized');
  assert.equal(JSON.parse(fs.files['D\\coding-qwen4.json']).args[3], '5696');
  assert.deepEqual(calls, [['profile', 'create', 'coding-qwen4-sized', '--from-config', 'D\\coding-qwen4.json', '--json']]);
  await prepareSizedProfile('coding-qwen4', 4000, cfg, io, fs);
  assert.equal(calls.length, 1, 'the saved profile already exists');
  assert.equal(JSON.parse(fs.files['D\\coding-qwen4.json']).args[3], '6016');
});

test('prepareSizedProfile starts the original profile when the value would not change or the engine is main', async () => {
  const fs = memoryFs({
    'P\\a.json': JSON.stringify({ source_config: 'A.json' }),
    'A.json': JSON.stringify({ args: ['--vram-reserve', '5696'] }),
    'P\\b.json': JSON.stringify({ source_config: 'B.json' }),
    'B.json': JSON.stringify({ args: main }),
  });
  const io = { profilesDir: 'P', sizedDir: 'D', strata: async () => assert.fail('no profile is created') };
  assert.equal((await prepareSizedProfile('a', 3660, cfg, io, fs)).runtime, 'a');
  assert.equal((await prepareSizedProfile('b', 3660, cfg, io, fs)).runtime, 'b');
  assert.equal(fs.files['D\\a.json'], undefined);
});
