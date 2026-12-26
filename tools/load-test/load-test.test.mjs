import assert from 'node:assert/strict';
import test from 'node:test';
import { changed, memoryLines } from './load-test.mjs';

const config = { port: 8093, args: ['--kv', 'int8', '--max-context', '131072'], env: { A: '1' } };

test('changes environment values, arguments and the port in a copy', () => {
  const next = changed(config, { env: ['A=2', 'B=x=y'], arg: ['--max-context=49152'], port: 8097 });
  assert.deepEqual(next, { port: 8097, args: ['--kv', 'int8', '--max-context', '49152'], env: { A: '2', B: 'x=y' } });
  assert.equal(config.args[3], '131072');
});

test('refuses an argument the profile does not have, and a setting without a value', () => {
  assert.throws(() => changed(config, { arg: ['--nope=1'], port: 1 }), /not in this profile/);
  assert.throws(() => changed(config, { env: ['A'], port: 1 }), /NAME=VALUE/);
});

test('keeps the engine lines about memory only', () => {
  assert.deepEqual(memoryLines('hello\nstrata: expert cache 4485 slots\r\nbye'), ['strata: expert cache 4485 slots']);
});
