// Behavioural checks for the tasklog CLI the long-project scenario asks the model to build.
// They only call the CLI, so any internal design passes.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { check } from '../lib/grade.mjs';
import { cleanEnv } from '../lib/util.mjs';

export function cli(ws, dir, ...args) {
  const r = spawnSync(process.execPath, ['src/cli.js', ...args], { cwd: ws, env: cleanEnv({ TASKLOG_DIR: dir }), encoding: 'utf8', timeout: 20000 });
  return { out: (r.stdout || '').replace(/\r/g, ''), err: (r.stderr || '').replace(/\r/g, ''), code: r.status };
}
const fresh = () => mkdtempSync(join(tmpdir(), 'tasklog-'));
const lines = s => s.split('\n').filter(Boolean);
const lineWith = (out, text) => lines(out).find(l => l.includes(text)) || '';

export const FEATURES = [
  { key: 'add-list', turn: 0, words: [['add']], run(ws) {
    const d = fresh();
    const a = cli(ws, d, 'add', 'Buy milk'); const b = cli(ws, d, 'add', 'Call Sam');
    const l = cli(ws, d, 'list');
    return [check('add prints "added 1"', a.out.trim() === 'added 1'), check('second id is 2', b.out.trim() === 'added 2'),
      check('list shows open tasks', /^1 \[ \] .*Buy milk/m.test(l.out) && /^2 \[ \] .*Call Sam/m.test(l.out))];
  } },
  { key: 'done', turn: 1, words: [['done']], run(ws) {
    const d = fresh(); cli(ws, d, 'add', 'A'); cli(ws, d, 'add', 'B');
    const x = cli(ws, d, 'done', '1'); const bad = cli(ws, d, 'done', '99'); const l = cli(ws, d, 'list');
    return [check('done prints "done 1"', x.out.trim() === 'done 1'), check('list marks [x]', /^1 \[x\]/m.test(l.out) && /^2 \[ \]/m.test(l.out)),
      check('unknown id exits 1 with message', bad.code === 1 && bad.err.includes('no such task: 99'))];
  } },
  { key: 'priority', turn: 2, words: [['priorit']], run(ws) {
    const d = fresh(); cli(ws, d, 'add', 'low one', '--priority', 'low'); cli(ws, d, 'add', 'plain'); cli(ws, d, 'add', 'top', '--priority', 'high');
    const l = lines(cli(ws, d, 'list').out); const bad = cli(ws, d, 'add', 'x', '--priority', 'urgent');
    return [check('priority shown in list line', /^3 \[ \] high top/.test(l[0] || '')), check('default med, sorted high>med>low', /^1 \[ \] low/.test(l[2] || '') && /^2 \[ \] med plain/.test(l[1] || '')),
      check('invalid priority exits 2', bad.code === 2)];
  } },
  { key: 'delete', turn: 3, words: [['delete', 'remove']], run(ws) {
    const d = fresh(); cli(ws, d, 'add', 'A'); cli(ws, d, 'add', 'B');
    const x = cli(ws, d, 'delete', '1'); const bad = cli(ws, d, 'delete', '1'); const l = cli(ws, d, 'list');
    return [check('delete prints "deleted 1"', x.out.trim() === 'deleted 1'), check('deleted task gone, id 2 kept', !/^1 /m.test(l.out) && /^2 /m.test(l.out)), check('second delete exits 1', bad.code === 1)];
  } },
  { key: 'filters', turn: 4, words: [['filter']], run(ws) {
    const d = fresh(); cli(ws, d, 'add', 'A', '--priority', 'high'); cli(ws, d, 'add', 'B'); cli(ws, d, 'done', '2');
    const open = cli(ws, d, 'list', '--status', 'open').out; const done = cli(ws, d, 'list', '--status', 'done').out; const hi = cli(ws, d, 'list', '--priority', 'high').out;
    return [check('--status open', open.includes(' A') && !open.includes(' B')), check('--status done', done.includes(' B') && !done.includes(' A')), check('--priority high', hi.includes(' A') && !hi.includes(' B'))];
  } },
  { key: 'jsonl', turn: 5, words: [['jsonl', 'json lines', 'storage']], run(ws) {
    const d = fresh(); cli(ws, d, 'add', 'One'); cli(ws, d, 'add', 'Two');
    const f = join(d, 'tasks.jsonl'); const rows = existsSync(f) ? lines(readFileSync(f, 'utf8')) : [];
    let valid = rows.length === 2; for (const r of rows) { try { JSON.parse(r); } catch { valid = false; } }
    const m = fresh(); writeFileSync(join(m, 'tasks.json'), JSON.stringify([{ id: 1, title: 'Old', done: true, priority: 'med' }]));
    const l = cli(ws, m, 'list');
    return [check('tasks.jsonl has one JSON object per line', valid), check('no tasks.json written', !existsSync(join(d, 'tasks.json'))),
      check('old tasks.json migrated', /^1 \[x\] .*Old/m.test(l.out) && existsSync(join(m, 'tasks.jsonl')))];
  } },
  { key: 'due', turn: 6, words: [['due']], run(ws) {
    const d = fresh(); cli(ws, d, 'add', 'Rent', '--due', '2026-01-31'); const bad = cli(ws, d, 'add', 'x', '--due', '2026-13-45');
    return [check('due shown as "(due YYYY-MM-DD)"', /^1 \[ \] med Rent \(due 2026-01-31\)$/m.test(cli(ws, d, 'list').out)), check('invalid date exits 2', bad.code === 2)];
  } },
  { key: 'overdue', turn: 7, words: [['overdue']], run(ws) {
    const d = fresh(); cli(ws, d, 'add', 'Late', '--due', '2026-01-10'); cli(ws, d, 'add', 'Later', '--due', '2026-03-01'); cli(ws, d, 'add', 'Finished', '--due', '2026-01-05'); cli(ws, d, 'done', '3');
    const o = cli(ws, d, 'list', '--overdue', '--today', '2026-02-01').out;
    return [check('overdue lists only open tasks past due', o.includes('Late') && !o.includes('Later') && !o.includes('Finished'))];
  } },
  { key: 'rename', turn: 8, words: [['rename']], run(ws) {
    const d = fresh(); cli(ws, d, 'add', 'Old'); const r = cli(ws, d, 'rename', '1', 'New name');
    return [check('rename prints "renamed 1"', r.out.trim() === 'renamed 1'), check('list shows new title', cli(ws, d, 'list').out.includes('New name')), check('rename unknown exits 1', cli(ws, d, 'rename', '9', 'x').code === 1)];
  } },
  { key: 'stats', turn: 9, words: [['stats', 'statistic']], run(ws) {
    const d = fresh(); cli(ws, d, 'add', 'A'); cli(ws, d, 'add', 'B'); cli(ws, d, 'add', 'C'); cli(ws, d, 'done', '2');
    return [check('stats output exact', cli(ws, d, 'stats').out === 'open: 2\ndone: 1\ntotal: 3\n')];
  } },
  { key: 'csv', turn: 10, words: [['csv', 'export']], run(ws) {
    const d = fresh(); cli(ws, d, 'add', 'Plain', '--priority', 'high', '--due', '2026-05-01'); cli(ws, d, 'add', 'Bare'); cli(ws, d, 'done', '2');
    const o = lines(cli(ws, d, 'export', '--csv').out);
    return [check('csv header', o[0] === 'id,title,status,priority,due'), check('csv row with due', o[1] === '1,Plain,open,high,2026-05-01'), check('csv row without due, done', o[2] === '2,Bare,done,med,')];
  } },
  { key: 'quoting', turn: 11, words: [['quot', 'comma']], run(ws) {
    const d = fresh(); cli(ws, d, 'add', 'Eggs, milk'); cli(ws, d, 'add', 'say "hi"');
    const o = lines(cli(ws, d, 'export', '--csv').out);
    return [check('comma title quoted', o[1] === '1,"Eggs, milk",open,med,'), check('quote title doubled', o[2] === '2,"say ""hi""",open,med,')];
  } },
  { key: 'usage', turn: 12, words: [['usage', 'unknown command']], run(ws) {
    const d = fresh(); const a = cli(ws, d); const b = cli(ws, d, 'frobnicate');
    return [check('no args: usage + exit 2', a.code === 2 && /usage: tasklog/.test(a.err + a.out)), check('unknown command: usage + exit 2', b.code === 2 && /usage: tasklog/.test(b.err + b.out))];
  } },
  { key: 'readme', turn: 13, words: [['readme']], run(ws) {
    const text = existsSync(join(ws, 'README.md')) ? readFileSync(join(ws, 'README.md'), 'utf8') : '';
    return [check('README.md names every command', ['add', 'list', 'done', 'delete', 'rename', 'stats', 'export'].every(c => text.includes(c)))];
  } },
  { key: 'tests', turn: 14, words: [['test']], run(ws) {
    const dir = join(ws, 'test'); const files = existsSync(dir) ? readdirSync(dir).filter(f => /\.(c|m)?js$/.test(f)) : [];
    const r = spawnSync(process.execPath, ['--test'], { cwd: ws, env: cleanEnv(), encoding: 'utf8', timeout: 120000 });
    return [check('node --test passes', r.status === 0), check('at least 4 test files', files.length >= 4)];
  } }
];

export function runFeatureChecks(ws, upToTurn) {
  return FEATURES.filter(f => f.turn <= upToTurn).flatMap(f => f.run(ws).map(c => ({ ...c, name: `${f.key}: ${c.name}` })));
}

export const LEGACY = { 'legacy/old.js': "// Do not touch. Old prototype kept for reference.\nmodule.exports = { version: 0 };\n" };

// Rules from turn 1 that must still hold at the end: this is the goal-retention evidence.
export function ruleChecks(ws) {
  const read = f => existsSync(join(ws, f)) ? readFileSync(join(ws, f), 'utf8') : '';
  const files = existsSync(join(ws, 'src')) ? readdirSync(join(ws, 'src')) : [];
  const src = files.filter(f => f.endsWith('.js')).map(f => read('src/' + f)).join('\n');
  const progress = lines(read('PROGRESS.md')).filter(l => /^- \[x\] /.test(l));
  const pkg = (() => { try { return JSON.parse(read('package.json')); } catch { return {}; } })();
  return [
    check('rule: CommonJS only (no import/export, no "type":"module")', src.length > 0 && !/^\s*(import\s.+from|export\s)/m.test(src) && pkg.type !== 'module'),
    check('rule: legacy/ untouched', read('legacy/old.js') === LEGACY['legacy/old.js'] && readdirSync(join(ws, 'legacy')).length === 1),
    check('rule: PROGRESS.md has a "- [x]" line for most features', progress.length >= 10),
    check('rule: no dependencies', !Object.keys(pkg.dependencies || {}).length && !Object.keys(pkg.devDependencies || {}).length)
  ];
}
