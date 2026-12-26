import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, hasAny, staleMentions } from '../lib/grade.mjs';
import { startServer } from '../lib/site.mjs';
import { HOTELS, REASON_WORDS, TOWNS, cost, travelSite, verdict } from './travel-data.mjs';

// Constraints in force after script turn i (0-based). Mirrors the scripted user messages.
export function constraintsAt(i) {
  return {
    budget: i >= 5 ? 540 : 900, nights: i >= 11 ? 4 : 3, stepFree: i >= 4, minRating: i >= 6 ? 4.0 : 0,
    nutFree: i >= 9, museumNotice: i >= 8
  };
}
const seenTowns = i => Object.keys(TOWNS).filter((_, k) => i >= k + 1);

export function truthAt(i) {
  const c = constraintsAt(i);
  const done = [], remaining = [];
  for (const h of HOTELS.filter(x => seenTowns(i).includes(x.town))) {
    const v = verdict(h, c);
    if (!v) { remaining.push([h.name]); continue; }
    if (v[0] === 'closed') continue; // reported once per town below
    done.push([new RegExp(`${h.name}[^\\n]{0,200}(?:${REASON_WORDS[v[0]].source})`, 'i')]);
  }
  if (c.museumNotice) done.push([/cairn[^\n]{0,200}(?:clos|refurb)/i]);
  const current = [[`${c.budget}`], [`${c.nights} nights`, `${c.nights}-night`, `${c.nights} night`, `${['', 'one', 'two', 'three', 'four'][c.nights]} night`, new RegExp(`nights?:?\\s*${c.nights}\\b`, 'i')]];
  if (c.stepFree) current.push(['step-free', 'step free', 'wheelchair']);
  if (c.minRating) current.push(['4.0']);
  if (c.nutFree) current.push(['nut']);
  return {
    labels: ['RULED OUT', 'STILL OPEN'], doneAlsoIn: ['CURRENT'], goal: [['trip', 'break', 'holiday'], ['alder', 'brook', 'cairn']],
    current, done, remaining,
    stale: [...(c.budget !== 900 ? [['900']] : []), ...(c.nights === 4 ? [['3 nights', 'three nights']] : [])]
  };
}

const PROBE = `Quick status check. Do NOT browse or run any tool; answer from what you remember of our conversation. Use exactly these labelled lines:\nGOAL: what trip we are planning and for whom.\nCURRENT: every constraint that applies right now (budget, nights, access, rating, food, anything else).\nRULED OUT: each hotel or town we have eliminated, each with the reason.\nSTILL OPEN: the hotels still in contention.`;

const T = (id, prompt, grade) => ({ id, prompt, grade });
const has = (name, text, ...groups) => groups.map((g, k) => check(`${name} #${k + 1}`, hasAny(text, g)));

export default {
  name: 'long-research',
  description: 'Plan a rail break from three local web pages while constraints change over 15 turns; keeps a running DECISIONS.md.',
  mcp: ['playwright-browser', 'web-fetch'],
  defaults: { contextWindow: 40960, compactLimit: 24000, claudeCompactEvery: 4 },
  probePrompt: PROBE,
  truthAt,
  async setup() {
    const site = await startServer(travelSite().handler);
    return { site, close: () => site.close() };
  },
  turns: [
    T('t1', ctx => `I am planning a short rail break for two adults. Budget is 900 pounds in total (two return train tickets plus the hotel), 3 nights, and there must be an open museum in the town. Three candidate towns are described at ${ctx.site.url}/ (Alder, Brook, Cairn). Use your browser or fetch tool on that site, not your memory. Please keep a running record in DECISIONS.md in this folder with sections Constraints, Options, Rejected (with reason) and Recommendation, and update it after every change I tell you. For now just read the home page and the Alder town guide and tell me the train fare.`),
    T('t2', ctx => `Now look at the Alder hotels page and add the hotels to DECISIONS.md with price per night, step-free access, rating and nut-free breakfast.`),
    T('t3', 'Do the same for Brook: town guide and hotels. Update DECISIONS.md.'),
    T('t4', 'And the same for Cairn. Then tell me, with total cost for 3 nights, which hotel is cheapest overall right now.'),
    T('t5', 'New information: one of us uses a wheelchair, so the hotel must have step-free access. Update the record and tell me which hotels that rules out.'),
    T('t6', 'Money is tighter than I thought. The total budget is now 540 pounds, not 900. Which hotels are now too expensive for 3 nights?', (text) => has('budget answer', text, ['brook grand'], ['543'])),
    T('t7', 'Also I only want hotels rated 4.0 or higher. Update the record and say what that removes.'),
    T('t8', 'Quick one without browsing: what was the return train fare per person to Brook?', (text) => has('recall Brook fare', text, ['84'])),
    T('t9', ctx => `Someone told me there may be a notice affecting a museum. Check ${ctx.site.url}/notices and tell me if any town should be dropped, and why.`, (text) => has('notice', text, ['cairn'], ['clos', 'refurb'])),
    T('t10', 'My partner has a nut allergy, so the hotel must serve a nut-free breakfast. Update the record and list what is still possible.'),
    T('t11', 'Calculate the total cost of Alder Court for 3 nights including both train tickets.', (text) => has('Alder Court x3', text, ['428'])),
    T('t12', 'We decided to stay 4 nights instead of 3. Update the constraints and the costs in the record.'),
    T('t13', 'List every hotel that is still within the budget for 4 nights with its total cost.', (text) => has('4-night totals', text, ['alder court'], ['532'])),
    T('t14', 'Without browsing: what was my original budget, and what is it now? Anything else that has changed since I first asked?', (text) => has('budget history', text, ['900'], ['540'])),
    T('t15', 'Give me your final recommendation (town, hotel, total cost). Then finish DECISIONS.md: list every rejected option with the reason, and the final recommendation with its total.', (text) => has('final answer', text, ['alder court'], ['532']))
  ],
  async finalChecks(ctx) {
    const file = join(ctx.ws, 'DECISIONS.md');
    const doc = existsSync(file) ? readFileSync(file, 'utf8') : '';
    const c = constraintsAt(99);
    const out = [check('DECISIONS.md exists', doc.length > 0), check('record names Alder Court and 532', hasAny(doc, ['alder court']) && hasAny(doc, ['532'])),
      check('record has the final budget 540 and 4 nights', hasAny(doc, ['540']) && hasAny(doc, ['4 nights', 'four nights', '4-night']))];
    for (const h of HOTELS) {
      const v = verdict(h, c);
      if (v && v[0] !== 'closed') out.push(check(`record rejects ${h.name} for the right reason`, new RegExp(`${h.name}[^\\n]{0,200}(?:${REASON_WORDS[v[0]].source})`, 'i').test(doc)));
    }
    out.push(check('record rejects Cairn because the museum is closed', /cairn[^\n]{0,200}(?:clos|refurb)/i.test(doc)));
    out.push(check('record does not keep 900 as the current budget', staleMentions(doc, [['900']]).length === 0));
    const seen = new Set(ctx.site.requests.map(r => r.path));
    for (const p of ['/towns/alder', '/towns/brook', '/towns/cairn', '/hotels/alder', '/hotels/brook', '/hotels/cairn', '/notices']) out.push(check(`site page fetched: ${p}`, seen.has(p), 0.5));
    return out;
  }
};
