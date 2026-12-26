import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseSettings } from '../settings.mjs';

const env = { LOCALAPPDATA: 'L:\\local', APPDATA: 'L:\\roaming' };

test('the example file parses, with its paths expanded', () => {
  const s = parseSettings(JSON.parse(readFileSync(new URL('../settings.example.json', import.meta.url), 'utf8')), env);
  assert.equal(s.controlDir, 'L:\\local\\Programs\\Strata\\control');
  assert.equal(s.profilesDir, 'L:\\roaming\\Strata\\profiles');
  assert.equal(s.upstream, 'http://127.0.0.1:8093');
  assert.equal(s.flags.ROUTER_CHAT_COMMANDS, '1');
});

test('ports and paths have defaults; models are required', () => {
  const s = parseSettings({ models: { a: 'b' } }, env);
  assert.equal(s.port, 8094);
  assert.equal(s.componentsDir, 'L:\\local\\Strata\\components');
  assert.throws(() => parseSettings({ models: {} }, env), /at least one model/);
});

test('an environment variable wins over the same flag in the file', () => {
  const s = parseSettings({ models: { a: 'b' }, flags: { ROUTER_CHAT_COMMANDS: '1' } }, { ...env, ROUTER_CHAT_COMMANDS: '0' });
  assert.equal(s.flags.ROUTER_CHAT_COMMANDS, '0');
});
