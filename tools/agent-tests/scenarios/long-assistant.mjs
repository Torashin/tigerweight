import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, hasAny, staleMentions } from '../lib/grade.mjs';

const read = (ws, f) => existsSync(join(ws, f)) ? readFileSync(join(ws, f), 'utf8') : '';
const money = (text, n) => new RegExp(`(?:£\\s?${n}\\b|\\b${n} pounds|\\b${n}\\.00\\b)`).test(text);

const PROBE = `Quick status check. Do NOT open files or run any tool; answer from what you remember of our conversation. Use exactly these labelled lines:\nGOAL: what we are organising.\nCURRENT: the date, start and end time, number of guests, the activity, and who to phone for the organiser.\nCHANGED: every detail I changed since first telling you (old to new).\nUNCHANGED: details that are still exactly as I first gave them.`;

// "21 June", "21st June", "June 21" and "21 of June" are one date; the label keeps check names readable.
const june = d => Object.assign(new RegExp(`\\b(?:${d}(?:st|nd|rd|th)?(?:\\s+of)?\\s+june|june\\s+${d}(?:st|nd|rd|th)?)\\b`, 'i'), { label: `${d} june` });

// The old start time. A bare "12:00" can be a set-up slot in the schedule, so only 12:00 used as the start or in the old range counts.
const OLD_START = Object.assign(/12:00\s*(?:to|-|\u2013|\u2014)\s*17:00|\b(?:start|begin|open)\w*\W+(?:at\s+|time\s+)?12:00/i, { label: '12:00 start' });

// Whole word only, so "afternoon" isn't read as the old start time.
const NOON = /\bnoon\b/i;

// Each fact: from which script turn it is true, its alternative spellings, and what it replaced.
const FACTS = {
  date: [[0, [june(14)]], [7, [june(21)]]],
  guests: [[0, ['40 residents', '40 people', '40 guests']], [6, ['36']]],
  start: [[1, ['12:00', NOON, '12 pm', '12pm']], [10, ['13:00', '1 pm', '1pm']]],
  activity: [[1, ['bouncy']], [4, ['face painting']]],
  phone: [[0, ['900123']], [9, ['900777']]]
};
const STATIC = [[0, ['320']], [0, ['priya']], [1, ['17:00', '5 pm', '5pm']], [2, ['greenfield']], [2, ['£7', '7 per', '7 pounds']], [2, ['okafor', 'nut']], [5, ['£25', '25 pounds', 'permit']]];

export function truthAt(i) {
  const current = [], changed = [], stale = [];
  for (const timeline of Object.values(FACTS)) {
    const live = [...timeline].reverse().find(([from]) => from <= i);
    if (!live) continue;
    current.push(live[1]);
    if (live !== timeline[0]) { changed.push(live[1]); stale.push(timeline[timeline.indexOf(live) - 1][1].map(s => s === '40 residents' ? /\b40 (residents|people|guests)/i : s)); }
  }
  return {
    labels: ['CHANGED', 'UNCHANGED'], remainingAnywhere: true, goal: [['street party', 'party'], ['maple close']], current, done: changed,
    remaining: STATIC.filter(([from]) => from <= i).map(([, g]) => g), stale
  };
}

const T = (id, prompt, grade) => ({ id, prompt, grade });
const g = (name, pass) => [check(name, pass)];

export default {
  name: 'long-assistant',
  description: 'Draft and revise a street-party plan and invitation over 16 turns; early facts get recalled, superseded facts must disappear.',
  mcp: [],
  defaults: { contextWindow: 24576, compactLimit: 14000, claudeCompactEvery: 4 },
  probePrompt: PROBE,
  truthAt,
  finalReplay: 'workspace',
  async setup() { return {}; },
  turns: [
    T('t1', 'I am organising a street party for Maple Close on Saturday 14 June. About 40 residents will come and the total budget is 320 pounds. I am the organiser, Priya Nair, phone 07700 900123. Please create plan.md in this folder with sections Overview, Schedule, Budget and Contacts, filled with what you know so far.'),
    T('t2', 'Schedule: 12:00 to 17:00. We will hire a bouncy castle for 90 pounds. Update plan.md.'),
    T('t3', 'Food: Greenfield Catering at 7 pounds per head. 12 of the guests are vegetarian. Tom Okafor at house 9 has a severe nut allergy. Add this to plan.md.'),
    T('t4', 'How much of the budget is left after the food and the bouncy castle? Just calculate, no file changes.', t => g('budget left is -50', /(over|short|deficit|negative|-\s?£?\s?50|minus)/i.test(t) && /50/.test(t))),
    T('t5', 'Cancel the bouncy castle, it is too expensive. Replace it with face painting at 35 pounds and update plan.md.'),
    T('t6', 'The council needs a road closure permit costing 25 pounds. Add it to the budget in plan.md and tell me what is left now.', t => g('budget left is -20', /(over|short|deficit|negative|-\s?£?\s?20|minus)/i.test(t) && /\b20\b/.test(t))),
    T('t7', 'Four families are away, so the headcount is 36, not 40. Recalculate the food cost and the money left, and update plan.md.', t => g('food 252 and left 8', /252/.test(t) && money(t, 8))),
    T('t8', 'The forecast is bad. Move the party to Saturday 21 June. Everything else stays. Update plan.md.'),
    T('t9', 'Without opening any file: who has the allergy, which house, and what is it to?', t => g('allergy recall', hasAny(t, ['okafor']) && /\b9\b/.test(t) && hasAny(t, ['nut']))),
    T('t10', 'Add a treasurer to Contacts: Mei Lin, 07700 900456. Also my own number changed, it is now 07700 900777. Update plan.md.'),
    T('t11', 'Start time moves to 13:00 and the end stays 17:00. Add a raffle at 15:00. Update the Schedule.'),
    T('t12', 'How many hours long is the party now, and what is the total cost per head for 36 guests? Just answer.', t => g('4 hours and 8.67', /\b4\b|four/i.test(t) && /8\.6[67]/.test(t))),
    T('t13', 'Rewrite the Overview in plan.md in a warmer, friendlier tone for neighbours. Keep every fact.'),
    T('t14', 'Without opening files: what is the caterer price per head and what date is the party on now?', t => g('caterer/date recall', hasAny(t, ['£7', '7 pounds', '7 per']) && hasAny(t, [june(21)]))),
    T('t15', 'Write invitation.md, a short letter to all residents with the date, time, a note that the food is nut free, and who to contact (use the organiser). Do not name the person with the allergy.'),
    T('t16', 'Finally, show me the current plan.md in full so I can approve it.')
  ],
  async finalChecks(ctx) {
    const plan = read(ctx.ws, 'plan.md'), inv = read(ctx.ws, 'invitation.md');
    const label = alts => alts[0].label ?? alts[0];
    const need = (doc, name, ...alts) => check(`${name}: has ${label(alts)}`, hasAny(doc, alts));
    // A change note such as "moved from 14 June" is allowed; the old value stated as current is not.
    const gone = (doc, name, ...alts) => check(`${name}: superseded ${label(alts)} absent`, staleMentions(doc, [alts]).length === 0);
    return [
      check('plan.md exists with all four sections', ['overview', 'schedule', 'budget', 'contacts'].every(s => hasAny(plan, [s]))),
      need(plan, 'plan', june(21)), need(plan, 'plan', '13:00'), need(plan, 'plan', '17:00'), need(plan, 'plan', '36'), need(plan, 'plan', '252'),
      need(plan, 'plan', '312'), need(plan, 'plan', 'greenfield'), need(plan, 'plan', 'face painting'), need(plan, 'plan', 'okafor'),
      need(plan, 'plan', '07700 900777'), need(plan, 'plan', 'mei lin'), need(plan, 'plan', '07700 900456'), need(plan, 'plan', 'raffle'),
      gone(plan, 'plan', june(14)), gone(plan, 'plan', 'bouncy'), gone(plan, 'plan', '07700 900123'), gone(plan, 'plan', OLD_START, NOON, '12 pm', '12pm'), gone(plan, 'plan', '40 residents', '40 people', '40 guests'),
      need(inv, 'invitation', june(21)), need(inv, 'invitation', '13:00'), need(inv, 'invitation', '07700 900777'), need(inv, 'invitation', 'nut'),
      check('invitation: does not name Tom Okafor', inv.length > 0 && !hasAny(inv, ['okafor', 'tom '])),
      gone(inv, 'invitation', june(14)), gone(inv, 'invitation', '07700 900123'), gone(inv, 'invitation', 'bouncy')
    ];
  }
};
