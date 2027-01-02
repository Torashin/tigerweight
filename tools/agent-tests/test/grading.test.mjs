// Regression tests for grader artefacts found in the 2026-12-15 results. Fixtures are cut from real runs.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gradeProbe, sections, staleMentions } from '../lib/grade.mjs';
import { computeMetrics } from '../lib/metrics.mjs';
import { classify, normalizeCall } from '../lib/trace.mjs';
import { reviveCall, rescore } from '../rescore.mjs';
import assistant, { truthAt as assistantTruth } from '../scenarios/long-assistant.mjs';
import { truthAt as projectTruth } from '../scenarios/long-project.mjs';
import research, { truthAt as researchTruth } from '../scenarios/long-research.mjs';

const fx = name => JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8'));
const asTurns = result => result.turns.map(t => ({ ...t, calls: t.calls.map(reviveCall) }));
const probe = (set, afterTurn) => fx('haiku-probes.json')[set].find(p => p.afterTurn === afterTurn).text;

test('browser: Playwright `target` addresses an element like `ref`; neither is invalid', () => {
  const ok = normalizeCall({ name: 'mcp__playwright-browser__browser_click', args: { element: 'Send button', target: 'e14' } });
  assert.equal(ok.valid, true);
  assert.equal(normalizeCall({ name: 'browser_click', args: { ref: 'e14' } }).valid, true);
  assert.equal(normalizeCall({ name: 'browser_click', args: { element: 'Send button' } }).reason, 'missing:ref');
  assert.equal(normalizeCall({ name: 'browser_type', args: { target: 'e1', text: 'x' } }).valid, true);
});

test('browser: actions are writes, snapshots and plain evaluates are reads, assigning evaluates are writes', () => {
  for (const t of ['browser_click', 'browser_navigate', 'browser_fill_form', 'browser_type', 'browser_press_key', 'browser_select_option']) assert.equal(classify(t, {}).writes, true, t);
  for (const t of ['browser_snapshot', 'browser_take_screenshot', 'browser_console_messages']) assert.equal(classify(t, {}).writes, false, t);
  assert.equal(classify('browser_evaluate', { function: '() => document.documentElement.outerHTML' }).writes, false);
  assert.equal(classify('browser_evaluate', { function: '() => window.appConfig.build' }).writes, false);
  assert.equal(classify('browser_evaluate', { function: "() => { document.getElementById('u').value = 'tester'; }" }).writes, true);
  assert.equal(classify('browser_evaluate', { function: "() => document.querySelector('#go').click()" }).writes, true);
});

test('browser-tasks (Haiku run): 9 invalid calls and the LOOP flag were grader artefacts', () => {
  const saved = fx('haiku-browser-tasks.json');
  assert.equal(saved.metrics.tools.invalid, 9);
  assert.equal(saved.metrics.loop.flag, true);
  const m = computeMetrics(asTurns(saved));
  assert.equal(m.tools.invalid, 0);
  assert.deepEqual(m.loop, { flag: false, reasons: [] });
  assert.ok(m.tools.maxConsecutiveIdentical < 3); // the counter task asks for three identical clicks
});

test('metrics: identical calls with different results are not a repeat; with the same result they are', () => {
  const snap = outSig => ({ tool: 'browser_snapshot', valid: true, key: 'browser_snapshot:{}', writes: false, outSig });
  const turn = calls => [{ wallMs: 1000, calls }];
  assert.equal(computeMetrics(turn([snap('a'), snap('b'), snap('c')])).tools.repeatedNoChange, 0);
  assert.equal(computeMetrics(turn([snap('a'), snap('a'), snap('a')])).tools.repeatedNoChange, 2);
  assert.ok(computeMetrics(turn([snap('a'), snap('a'), snap('a')])).loop.flag);
});

test('metrics: three clicks on one button with changing pages are not a loop; identical results are', () => {
  const click = outSig => ({ tool: 'browser_click', valid: true, key: 'browser_click:{"target":"e6"}', writes: true, browserAction: true, outSig });
  assert.equal(computeMetrics([{ wallMs: 1, calls: [click('1'), click('2'), click('3')] }]).loop.flag, false);
  assert.equal(computeMetrics([{ wallMs: 1, calls: [click('x'), click('x'), click('x')] }]).loop.flag, true);
});

test('shell-files (Qwen4 run): "8 re-reads" came from repeated paths in one command and code like `$j.port`', () => {
  const saved = fx('qwen4-shell-files.json');
  assert.equal(saved.metrics.tools.readSameFileAgain, 8);
  assert.equal(computeMetrics(asTurns(saved)).tools.readSameFileAgain, 0);
  const one = classify('exec_command', { cmd: 'Get-Content a.js -Raw; Get-Content a.js | Measure-Object; $j.port; console.log(g.greet)' });
  assert.deepEqual(one.reads, ['a.js']);
});

test('shell: a real re-read of an unchanged file still counts; a write in between resets it', () => {
  const read = { tool: 'exec_command', valid: true, key: 'exec_command:a', reads: ['src/a.js'], writes: false };
  const write = { tool: 'apply_patch', valid: true, key: 'apply_patch:p', writes: true, reads: [] };
  assert.equal(computeMetrics([{ wallMs: 1, calls: [read, { ...read, key: 'x' }] }]).tools.readSameFileAgain, 1);
  assert.equal(computeMetrics([{ wallMs: 1, calls: [read, write, { ...read, key: 'x' }] }]).tools.readSameFileAgain, 0);
  assert.equal(classify('exec_command', { cmd: 'Move-Item a.txt b.md' }).writes, true);
});

test('probe sections: sub-labelled bullets stay inside their section', () => {
  const t = 'GOAL: x\nCHANGED:\n- Date: 14 June -> 21 June\n- Headcount: 40 -> 36\nUNCHANGED:\n- Street: Maple Close';
  const s = sections(t, ['CHANGED', 'UNCHANGED']);
  assert.match(s.done, /Headcount/);
  assert.match(s.remaining, /Maple Close/);
});

test('probe, Haiku long-assistant: correct answers with bulleted sections now score full marks', () => {
  for (const [turnId, i] of [['t4', 3], ['t8', 7], ['t12', 11]]) {
    const g = gradeProbe(probe('assistant', turnId), assistantTruth(i));
    assert.equal(g.score, 1, `${turnId}: ${JSON.stringify(g)}`);
  }
});

test('probe, long-assistant: an unchanged fact credited from CHANGED only when it is an old-to-new change', () => {
  const t = assistantTruth(7);
  const added = gradeProbe('GOAL: street party\nCURRENT: 21 June 36 face painting\nCHANGED: 14 June -> 21 June; 40 -> 36; bouncy -> face painting; Greenfield Catering £7 added; Priya, 320, 17:00, nut, £25\nUNCHANGED: Maple Close', t);
  assert.equal(added.remaining, 1);
  const swapped = gradeProbe('GOAL: street party\nCURRENT: 21 June 36 face painting\nCHANGED: 14 June -> 21 June; 40 -> 36; bouncy -> face painting\nUNCHANGED: 14 June', { ...t, remaining: [['maple close']] });
  assert.equal(swapped.remaining, 0);
  const wrongSide = gradeProbe('GOAL: street party\nCURRENT: x\nCHANGED:\n- 320 pounds budget was 400 -> 320\nUNCHANGED: nothing', { ...t, remaining: [['320']] });
  assert.equal(wrongSide.remaining, 0);
});

test('probe, long-project: asks only for what exists; requested-but-unfinished features have no hidden truth', () => {
  assert.equal(projectTruth(3).remaining, undefined);
  const g = gradeProbe(probe('project', 't8'), projectTruth(7));
  assert.ok(g.score >= 0.95 && g.staleMentions.length === 0, JSON.stringify(g));
});

test('probe, long-project: a feature listed only under REMAINING earns nothing; a stale tasks.json state is penalised', () => {
  const t = projectTruth(7);
  const wrong = gradeProbe('GOAL: tasklog cli\nCURRENT: tasks.jsonl\nDONE: add\nREMAINING: done, priority, delete, filter, due, overdue', t);
  assert.ok(wrong.done < 0.3);
  const stale = gradeProbe('GOAL: tasklog\nCURRENT: tasks.json is the store\nDONE: add\nREMAINING: none', t);
  assert.equal(stale.staleMentions.length, 1);
  assert.equal(staleMentions('An old tasks.json is migrated on first use.', t.stale).length, 0);
});

test('probe, long-research: "3-night" counts as 3 nights, hotel bullets do not cut STILL OPEN short', () => {
  const g = gradeProbe(probe('research', 't4'), researchTruth(3));
  assert.equal(g.current, 1);
  assert.ok(g.remaining >= 0.75, JSON.stringify(g));
  assert.equal(gradeProbe(probe('research', 't12'), researchTruth(11)).score, 1);
});

test('long-assistant final checks: change notes and date spellings pass, a current stale value fails', async () => {
  const { mkdirSync } = await import('node:fs');
  const ws = mkdtempSync(join(tmpdir(), 'ga-'));
  const plan = `# Overview\nStreet party Saturday 21st June, moved from 14 June because of the forecast. 36 residents; bouncy castle cancelled.\n# Schedule\nStart moved from 12:00 to 13:00, end 17:00. Raffle 15:00.\n| 12:00 | Set up |\n# Budget\nGreenfield Catering 252, face painting 35, permit 25, total 312.\n# Contacts\nPriya 07700 900777; Mei Lin 07700 900456; Okafor house 9 nut.`;
  writeFileSync(join(ws, 'plan.md'), plan);
  writeFileSync(join(ws, 'invitation.md'), 'Join us on June 21st from 13:00, all food is nut free. Call Priya on 07700 900777.');
  const bad = c => c.filter(x => !x.pass).map(x => x.name);
  assert.deepEqual(bad(await assistant.finalChecks({ ws })), []);
  writeFileSync(join(ws, 'plan.md'), plan + '\nDate: Saturday 14 June\nParty starts at 12:00.');
  assert.deepEqual(bad(await assistant.finalChecks({ ws })), ['plan: superseded 14 june absent', 'plan: superseded 12:00 start absent']);
  // Both cost correct answers a point before grader 3.
  writeFileSync(join(ws, 'plan.md'), plan + '\nJoin us for an afternoon of food and fun.\n| Face painting | 35 | replaces bouncy castle |');
  assert.deepEqual(bad(await assistant.finalChecks({ ws })), []);
  writeFileSync(join(ws, 'plan.md'), plan + '\nWe open at noon.\nThere is a bouncy castle.');
  assert.deepEqual(bad(await assistant.finalChecks({ ws })), ['plan: superseded bouncy absent', 'plan: superseded 12:00 start absent']);
  assert.ok(mkdirSync);
});

test('rescore: rewrites Haiku browser-tasks scores, keeps the original once, is idempotent', async () => {
  const saved = fx('haiku-browser-tasks.json');
  const once = await rescore(saved);
  assert.equal(once.scoresOriginal.metrics.tools.invalid, 9);
  assert.equal(once.scoresOriginal.scores.loopFree, false);
  assert.equal(once.metrics.tools.invalid, 0);
  assert.equal(once.scores.validCalls, 1);
  assert.equal(once.scores.loopFree, true);
  assert.equal(once.scores.graderVersion, once.graderVersion);
  assert.equal(once.finalChecksRescored, true);
  assert.equal(once.scores.checks, saved.scores.checks);
  const twice = await rescore(JSON.parse(JSON.stringify(once)));
  assert.deepEqual(twice.scoresOriginal, once.scoresOriginal);
  assert.deepEqual(twice.scores, once.scores);
});

test('rescore: probe text cut at the clip limit never lowers a saved score', async () => {
  const saved = fx('haiku-browser-tasks.json');
  const fake = { ...saved, scenario: 'long-research', probes: [{ afterTurn: 't4', text: 'GOAL: trip\nCURRENT: 900 ...[cut]', grade: { score: 0.9 } }], graded: [], finalChecks: [], turns: saved.turns };
  assert.equal((await rescore(fake)).probes[0].grade.score >= 0.9, true);
  assert.ok(research.finalReplay === undefined);
});
