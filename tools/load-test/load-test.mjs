// Loads one Strata profile with chosen settings changed, asks it the same questions each time and records the speed.
// Your own profile is never edited: the test saves a temporary copy, and removes it afterwards. See README.md.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const here = path.dirname(fileURLToPath(import.meta.url));
const pair = text => {
  const i = text.indexOf('=');
  if (i < 1) throw new Error(`expected NAME=VALUE, got "${text}"`);
  return [text.slice(0, i), text.slice(i + 1)];
};

// A copy of the run configuration with environment values and engine arguments changed.
export function changed(config, { env = [], arg = [], port }) {
  const next = structuredClone(config);
  next.port = port;
  next.env = { ...next.env, ...Object.fromEntries(env.map(pair)) };
  for (const [flag, value] of arg.map(pair)) {
    const i = next.args.indexOf(flag);
    if (i === -1) throw new Error(`${flag} is not in this profile's arguments`);
    next.args[i + 1] = value;
  }
  return next;
}

// The engine's own lines about memory: how much RAM it found, how much it took and how many experts went on the card.
export const memoryLines = log => log.split('\n').filter(l => /expert arena|file tier|RAM copy|expert cache/i.test(l)).map(l => l.trim().slice(0, 300)).slice(0, 25);

const longText = Array.from({ length: 1500 }, (_, i) => `Shelf ${i + 1} holds ${(i * 37) % 101} blue boxes and ${(i * 53) % 97} red ones.`).join(' ');
const QUESTIONS = [
  ['short', 'Write about 400 words on how tea is grown and processed.'],
  ['short', 'Write about 400 words on the history of the bicycle.'],
  ['short', 'Write about 400 words on how a refrigerator works.'],
  ['long', `${longText}\n\nDescribe this stock list in about 250 words.`],
];

async function ask(port, text) {
  const response = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'x', messages: [{ role: 'user', content: text }], max_tokens: 900 }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error?.message ?? `HTTP ${response.status}`);
  return {
    prompt_tokens: body.usage?.prompt_tokens, output_tokens: body.usage?.completion_tokens,
    write_tok_s: body.timings?.predicted_per_second ?? null, read_tok_s: body.timings?.prompt_per_second ?? null,
  };
}

async function main() {
  const { values: v } = parseArgs({ options: {
    profile: { type: 'string' }, label: { type: 'string', default: 'base' }, env: { type: 'string', multiple: true }, arg: { type: 'string', multiple: true },
    port: { type: 'string', default: '8097' }, out: { type: 'string', default: path.join(here, 'results.jsonl') },
  } });
  if (!v.profile) throw new Error('usage: node load-test.mjs --profile NAME [--label TEXT] [--env NAME=VALUE]... [--arg=--flag=VALUE]...');

  const local = process.env.LOCALAPPDATA;
  const control = process.env.STRATA_CONTROL_DIR ?? path.join(local, 'Programs', 'Strata', 'control');
  const profiles = process.env.STRATA_PROFILES_DIR ?? path.join(process.env.APPDATA, 'Strata', 'profiles');
  const strataEnv = { ...process.env, STRATA_HOME: control, STRATA_COMPONENTS_DIR: path.join(local, 'Strata', 'components'), PYTHONUTF8: '1' };
  const strata = (...args) => spawnSync(path.join(control, 'python', 'python.exe'), [path.join(control, 'strata.py'), ...args, '--json'], { cwd: control, env: strataEnv, encoding: 'utf8' });
  const readJson = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

  const port = Number(v.port);
  const config = changed(readJson(readJson(path.join(profiles, `${v.profile}.json`)).source_config), { env: v.env, arg: v.arg, port });
  const id = 'tigerweight-load-test';
  const work = path.join(os.tmpdir(), id);
  mkdirSync(work, { recursive: true });
  config.log = path.join(work, 'engine.log');
  const source = path.join(work, 'config.json');
  const saved = path.join(profiles, `${id}.json`);
  const logStart = existsSync(config.log) ? statSync(config.log).size : 0;
  const result = { label: v.label, at: new Date().toISOString(), profile: v.profile, env: v.env ?? [], arg: v.arg ?? [], free_ram_gib: +(os.freemem() / 2 ** 30).toFixed(2), answers: [] };
  try {
    writeFileSync(source, JSON.stringify(config, null, 2));
    writeFileSync(saved, JSON.stringify({ id, overrides: {}, schema_version: 1, source_config: source }, null, 2));
    const started = strata('runtime', 'start', '--profile', id, '--wait', '300');
    if (started.status !== 0) throw new Error(`Strata did not start: ${(started.stderr || started.stdout || String(started.error)).slice(-400)}`);
    for (const [kind, text] of QUESTIONS) {
      const answer = { kind, ...(await ask(port, text)) };
      result.answers.push(answer);
      console.log(`${kind}: wrote ${answer.write_tok_s ?? '?'} tokens/s, read ${answer.read_tok_s ?? '?'} tokens/s`);
    }
  } catch (error) {
    result.error = error.message;
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    strata('runtime', 'stop', '--profile', id);
    strata('runtime', 'cleanup', '--profile', id);
    rmSync(saved, { force: true });
  }
  if (existsSync(config.log)) result.engine = memoryLines(readFileSync(config.log, 'latin1').slice(logStart));
  appendFileSync(v.out, `${JSON.stringify(result)}\n`);
  console.log(`Saved to ${v.out}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
