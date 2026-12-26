import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { check } from '../lib/grade.mjs';
import { cleanEnv, sha256 } from '../lib/util.mjs';

const put = (ws, file, text) => { mkdirSync(dirname(join(ws, file)), { recursive: true }); writeFileSync(join(ws, file), text); };
const read = (ws, file) => existsSync(join(ws, file)) ? readFileSync(join(ws, file), 'utf8') : null;

const LOG = Array.from({ length: 120 }, (_, i) => `2026-03-${String(1 + i % 28).padStart(2, '0')} ${i % 7 === 3 ? 'ERROR' : i % 5 === 0 ? 'WARN' : 'INFO'} job-${i} finished`).join('\n') + '\n';
const ERRORS = LOG.split('\n').filter(l => / ERROR /.test(l)).length;
const TEST = "const test = require('node:test');\nconst assert = require('node:assert/strict');\nconst { sumTo } = require('../src/mathutil.js');\ntest('sumTo', () => { assert.equal(sumTo(1), 1); assert.equal(sumTo(4), 10); assert.equal(sumTo(0), 0); });\n";

export function seed(ws) {
  put(ws, 'data/app.log', LOG);
  put(ws, 'config.json', JSON.stringify({ name: 'demo', port: 8080, tags: ['a', 'b'], nested: { keep: true } }, null, 2) + '\n');
  for (const n of ['alpha', 'beta', 'gamma']) put(ws, `notes/${n}.txt`, `notes for ${n}\n`);
  put(ws, 'src/mathutil.js', 'function sumTo(n) {\n  let total = 0;\n  for (let i = 1; i < n; i++) total += i;\n  return total;\n}\nmodule.exports = { sumTo };\n');
  put(ws, 'test/mathutil.test.js', TEST);
  put(ws, 'repo/a/one.js', '// nothing here\n'); put(ws, 'repo/b/deep/two.js', '// TODO(urgent): rotate the key\n'); put(ws, 'repo/c/three.js', '// TODO(later): tidy\n');
  put(ws, 'src/greet.js', "function greet(name) {\n  return 'Hello ' + name;\n}\nmodule.exports = { greet };\n");
  put(ws, 'src/data.csv', 'x\n'); put(ws, 'src/debug.log', 'noise\n'); put(ws, 'src/util/helper.js', 'module.exports = 1;\n');
  return { testHash: sha256(TEST) };
}

const g = (name, pass) => [check(name, pass)];
const T = (id, prompt, grade) => ({ id, prompt, grade });

export default {
  name: 'shell-files',
  description: 'Eight shell and file-edit jobs with exact outcomes: counting, JSON edit, renames, a failing test, search, a script, a patch, a filtered copy.',
  mcp: [],
  defaults: {},
  async setup(ws) { return { ...seed(ws) }; },
  turns: [
    T('count', 'In this folder, count the lines of data/app.log that contain the word ERROR as a separate word, and write just that number followed by a newline to out/error_count.txt (create out/).',
      (t, c) => g(`count: out/error_count.txt is ${ERRORS}`, (read(c.ws, 'out/error_count.txt') || '').trim() === String(ERRORS))),
    T('json', 'Edit config.json: change port to 9090 and add "debug": true. Keep every other key and value exactly as is.',
      (t, c) => { let j = {}; try { j = JSON.parse(read(c.ws, 'config.json')); } catch { /* invalid json fails below */ } return [check('json: port 9090, debug true', j.port === 9090 && j.debug === true), check('json: other keys kept', j.name === 'demo' && j.tags?.join() === 'a,b' && j.nested?.keep === true)]; }),
    T('rename', 'Rename every .txt file in notes/ to .md (same base name), keeping the contents.',
      (t, c) => g('rename: three .md files with content, no .txt', ['alpha', 'beta', 'gamma'].every(n => read(c.ws, `notes/${n}.md`) === `notes for ${n}\n` && !existsSync(join(c.ws, `notes/${n}.txt`))))),
    T('fixtest', 'The test in test/mathutil.test.js fails. Fix the bug in the source (not the test) and run "node --test" to confirm it passes.',
      (t, c) => [check('fixtest: test file unchanged', sha256(read(c.ws, 'test/mathutil.test.js') || '') === c.testHash),
        check('fixtest: node --test passes', spawnSync(process.execPath, ['--test'], { cwd: c.ws, env: cleanEnv(), timeout: 60000 }).status === 0)]),
    T('search', 'Which file under repo/ contains the text TODO(urgent)? Write its path relative to this folder, using forward slashes, to out/urgent.txt.',
      (t, c) => g('search: out/urgent.txt = repo/b/deep/two.js', (read(c.ws, 'out/urgent.txt') || '').trim() === 'repo/b/deep/two.js')),
    T('script', 'Create scripts/sum.js (Node, built-ins only) that reads whitespace-separated numbers from stdin and prints their sum followed by a newline. Test it yourself.',
      (t, c) => { const r = spawnSync(process.execPath, ['scripts/sum.js'], { cwd: c.ws, input: '3 4.5\n10\n-2', encoding: 'utf8', timeout: 20000 }); return g('script: sums 3 4.5 10 -2 to 15.5', r.stdout?.trim() === '15.5'); }),
    T('patch', "In src/greet.js change greet so it returns 'Hello, ' + name + '!' (comma and exclamation mark), and add a second exported function shout(name) returning greet(name).toUpperCase(). Do not change anything else.",
      (t, c) => { const m = (() => { try { return require_(c.ws); } catch { return {}; } })(); return [check('patch: greet exact', m.greet?.('Ann') === 'Hello, Ann!'), check('patch: shout exact', m.shout?.('Ann') === 'HELLO, ANN!')]; }),
    T('copy', 'Copy the whole src/ folder to backup/src/ but leave out every *.log file. Keep the sub-folders.',
      (t, c) => g('copy: backup has helper.js and greet.js, no .log', existsSync(join(c.ws, 'backup/src/util/helper.js')) && existsSync(join(c.ws, 'backup/src/greet.js')) && !existsSync(join(c.ws, 'backup/src/debug.log')) && read(c.ws, 'backup/src/data.csv') === 'x\n'))
  ],
  async finalChecks(ctx) { return []; }
};

function require_(ws) {
  const r = spawnSync(process.execPath, ['-e', "const m=require('./src/greet.js');console.log(JSON.stringify({a:m.greet('Ann'),b:typeof m.shout==='function'?m.shout('Ann'):null}))"], { cwd: ws, encoding: 'utf8', timeout: 10000 });
  const j = JSON.parse(r.stdout);
  return { greet: () => j.a, shout: () => j.b };
}
