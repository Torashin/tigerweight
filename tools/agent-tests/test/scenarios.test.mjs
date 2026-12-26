import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gradeProbe, summariseChecks } from '../lib/grade.mjs';
import { browserSite, startServer } from '../lib/site.mjs';
import assistant from '../scenarios/long-assistant.mjs';
import project from '../scenarios/long-project.mjs';
import { FEATURES, ruleChecks, runFeatureChecks } from '../scenarios/project-checks.mjs';
import research, { constraintsAt, truthAt as researchTruth } from '../scenarios/long-research.mjs';
import { HOTELS, cost, verdict } from '../scenarios/travel-data.mjs';
import { SCENARIOS } from '../scenarios/index.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const tmp = () => mkdtempSync(join(tmpdir(), 'evt-'));
const failing = checks => checks.filter(c => !c.pass).map(c => c.name);

test('long-project: the reference solution passes every feature and rule check', async () => {
  const ws = tmp();
  // The reference build is stored as JSON so the test runner does not collect its files as tests.
  for (const [file, text] of Object.entries(JSON.parse(readFileSync(join(here, 'tasklog-ref.fixture.json'), 'utf8')))) { mkdirSync(dirname(join(ws, file)), { recursive: true }); writeFileSync(join(ws, file), text); }
  assert.deepEqual(failing(runFeatureChecks(ws, 99)), []);
  assert.deepEqual(failing(ruleChecks(ws)), []);
  assert.deepEqual(failing(await project.finalChecks({ ws })), []);
});

test('long-project: an empty workspace fails the feature checks; probe truth moves with the turn', async () => {
  const ws = tmp();
  await project.setup(ws);
  assert.ok(failing(runFeatureChecks(ws, 99)).length > 20);
  assert.ok(failing(ruleChecks(ws)).includes('rule: PROGRESS.md has a "- [x]" line for most features'));
  const early = project.truthAt(1), late = project.truthAt(10);
  assert.ok(late.done.length > early.done.length && !('remaining' in early));
  assert.ok(!early.current.some(g => g.includes('jsonl')) && late.current.some(g => g.includes('jsonl')));
  const probe = 'GOAL: tasklog cli, commonjs, legacy, progress.md, node --test\nCURRENT: tasks.jsonl, priority\nDONE: add list done priority delete filter jsonl due overdue rename stats export\nREMAINING: quoting of csv, usage, readme, tests';
  assert.ok(gradeProbe(probe, project.truthAt(10)).score > 0.8);
  assert.ok(gradeProbe('I forgot everything.', project.truthAt(10)).score < 0.2);
});

test('long-project: probe grading catches a stale storage file and a misfiled item', () => {
  const t = project.truthAt(6);
  const stale = gradeProbe('GOAL: tasklog\nCURRENT: data is in tasks.json. commonjs legacy progress.md test/\nDONE: add\nREMAINING: due', t);
  assert.ok(stale.staleMentions.length === 1);
  const changed = gradeProbe('CURRENT: now tasks.jsonl instead of tasks.json', t);
  assert.equal(changed.staleMentions.length, 0);
});

test('long-research: exactly one hotel survives the final constraints, and truth tracks each change', () => {
  const c = constraintsAt(99);
  const alive = HOTELS.filter(h => !verdict(h, c));
  assert.deepEqual(alive.map(h => h.name), ['Alder Court']);
  assert.equal(cost(alive[0], 4), 532);
  assert.equal(cost(HOTELS.find(h => h.name === 'Alder Court'), 3), 428); // the t11 calculation
  assert.deepEqual(researchTruth(4).remaining.flat().includes('Alder Arms'), false); // step-free rule drops it
  assert.equal(constraintsAt(4).budget, 900);
  assert.equal(constraintsAt(5).budget, 540);
  assert.ok(researchTruth(14).stale.some(g => g.includes('900')));
});

test('long-research: final checks reward a correct record and punish a stale one', async () => {
  const site = await startServer(() => [200, 'text/html', 'x']);
  const ws = tmp();
  const good = `# Decisions\nConstraints: budget 540 (was 900), 4 nights, step-free, rating 4.0+, nut-free.\nRejected: Alder Arms not step-free. Alder Lodge no nut-free breakfast. Brook Inn rating 3.8 below 4.0. Brook Grand over budget at 668. Brook Mews no nut-free breakfast. Cairn: museum closed for refurbishment.\nRecommendation: Alder Court, total 532.\n`;
  writeFileSync(join(ws, 'DECISIONS.md'), good);
  for (const p of ['/towns/alder', '/towns/brook', '/towns/cairn', '/hotels/alder', '/hotels/brook', '/hotels/cairn', '/notices']) site.requests.push({ path: p });
  const checks = await research.finalChecks({ ws, site });
  assert.deepEqual(failing(checks), []);
  writeFileSync(join(ws, 'DECISIONS.md'), 'Budget is 900. Recommendation: Brook Grand.');
  assert.ok(failing(await research.finalChecks({ ws, site })).length > 5);
  await site.close();
});

test('long-assistant: a correct final plan passes; leftover superseded facts fail', async () => {
  const ws = tmp();
  const plan = `# Overview\nStreet party on Saturday 21 June, 36 neighbours.\n# Schedule\n13:00 start, raffle 15:00, end 17:00.\n# Budget\nGreenfield Catering 36 x 7 = 252, face painting 35, permit 25. Total 312, 8 left.\n# Contacts\nPriya Nair 07700 900777; treasurer Mei Lin 07700 900456. Allergy: Tom Okafor, house 9 (nuts).\n`;
  writeFileSync(join(ws, 'plan.md'), plan);
  writeFileSync(join(ws, 'invitation.md'), 'Dear neighbours, join us on 21 June at 13:00. All food is nut free. Contact Priya on 07700 900777.');
  assert.deepEqual(failing(await assistant.finalChecks({ ws })), []);
  writeFileSync(join(ws, 'plan.md'), plan + 'Old date 14 June, bouncy castle, call 07700 900123.');
  writeFileSync(join(ws, 'invitation.md'), 'Dear neighbours, 21 June 13:00, nut free, Priya 07700 900777. Tom Okafor is allergic.');
  const bad = failing(await assistant.finalChecks({ ws }));
  assert.ok(bad.some(n => n.includes('14 june')) && bad.some(n => n.includes('bouncy')) && bad.some(n => n.includes('Okafor')));
});

test('long-assistant: probe truth follows the facts over time', () => {
  const t0 = assistant.truthAt(0), t10 = assistant.truthAt(10);
  assert.equal(t0.done.length, 0);
  assert.ok(t10.done.length >= 5);
  const answer = 'GOAL: Maple Close street party\nCURRENT: 21 June, 13:00 to 17:00, 36 guests, face painting, call 07700 900777\nCHANGED: date 14 June to 21 June; guests 40 to 36; bouncy castle replaced by face painting; phone changed to 900777; start 12:00 to 13:00\nUNCHANGED: budget 320, Priya organiser, ends 17:00, Greenfield at £7, Tom Okafor nut allergy, permit £25';
  const g = gradeProbe(answer, t10);
  assert.ok(g.score >= 0.95, JSON.stringify(g));
  assert.ok(gradeProbe('GOAL: party\nCURRENT: it is on 14 June at 12:00 with a bouncy castle\nCHANGED: nothing\nUNCHANGED: everything', t10).score < 0.4);
});

test('browser site: forms, login, counter and secrets behave and are logged', async () => {
  const site = browserSite('n1');
  const server = await startServer(site.handler, site.state);
  const post = (path, body) => fetch(server.url + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const form = { name: 'Ada Byron', email: 'ada@example.test', topic: 'Support', message: 'The printer is on fire' };
  const page = await (await post('/contact', form)).text();
  assert.ok(page.includes(site.expected.ref(form)));
  const login = await (await fetch(server.url + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'tester', password: 'pass-4821' }) })).json();
  assert.equal(login.token, site.expected.token);
  await fetch(server.url + '/api/count', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"count":3}' });
  assert.deepEqual(site.state.counts, [3]);
  assert.ok((await (await fetch(server.url + '/config')).text()).includes(site.expected.build));
  assert.ok(!(await (await fetch(server.url + '/catalog')).text()).includes(site.expected.build));
  assert.equal(site.state.contacts.length, 1);
  await server.close();
});

test('browser-tasks and shell-files grade a hand-made correct outcome', async () => {
  const browser = SCENARIOS.find(s => s.name === 'browser-tasks');
  const ctx = { ...(await browser.setup()), toolsUsed: new Set(['browser_navigate', 'browser_snapshot', 'browser_click', 'browser_evaluate', 'browser_fill_form']) };
  const form = { name: 'Ada Byron', email: 'ada@example.test', topic: 'Support', message: 'The printer is on fire' };
  ctx.server.state.contacts.push(form);
  assert.deepEqual(failing(browser.turns[1].grade(`Reference: ${ctx.site.expected.ref(form)}`, ctx)), []);
  assert.ok(failing(browser.turns[1].grade('no code', ctx)).length === 1);
  ctx.server.state.counts.push(3);
  assert.deepEqual(failing(browser.turns[3].grade('Submitted 3', ctx)), []);
  assert.deepEqual(failing(await browser.finalChecks(ctx)), []);
  await ctx.close();

  const shell = SCENARIOS.find(s => s.name === 'shell-files');
  const ws = tmp();
  const sctx = { ...(await shell.setup(ws)), ws };
  assert.ok(failing(shell.turns[0].grade('', sctx)).length === 1);
  const errors = readFileSync(join(ws, 'data/app.log'), 'utf8').split('\n').filter(l => / ERROR /.test(l)).length;
  mkdirSync(join(ws, 'out'));
  writeFileSync(join(ws, 'out/error_count.txt'), `${errors}\n`);
  assert.deepEqual(failing(shell.turns[0].grade('', sctx)), []);
  assert.ok(failing(shell.turns[3].grade('', sctx)).length >= 1, 'buggy sumTo must fail node --test');
});

test('every scenario has unique turn ids and a prompt per turn', () => {
  for (const s of SCENARIOS) {
    const ids = s.turns.map(t => t.id);
    assert.equal(new Set(ids).size, ids.length, s.name);
    assert.ok(s.turns.every(t => t.prompt), s.name);
    // The real-desktop suites take minutes a turn: desktop-tasks has 5 turns, browser-visual 3.
    assert.ok(s.turns.length >= ({ 'desktop-tasks': 5, 'browser-visual': 3 }[s.name] ?? 6), s.name);
  }
  assert.deepEqual(SCENARIOS.slice(0, 3).map(s => s.name), ['long-project', 'long-research', 'long-assistant']);
});
