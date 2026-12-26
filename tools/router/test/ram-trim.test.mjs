import test from 'node:test';
import assert from 'node:assert/strict';
import { trimRam } from '../ram-trim.mjs';

test('trim at load: reads the counts from the script\'s last line', async () => {
  const out = 'WARNING: something\r\n{"trimmed":216,"available_gib_before":18.15,"available_gib_after":20.02}\r\n';
  assert.deepEqual(await trimRam(async () => out), { trimmed: 216, available_gib_before: 18.15, available_gib_after: 20.02 });
});
