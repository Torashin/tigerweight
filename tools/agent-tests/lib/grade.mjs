// A "group" is a list of alternative spellings; the group matches when any one appears.
const norm = s => String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[–—]/g, '-').replace(/,(?=\d{3})/g, '');

export const hasAny = (text, group) => (Array.isArray(group) ? group : [group]).some(g => g instanceof RegExp ? g.test(String(text || '')) : norm(text).includes(norm(g)));
export const fraction = (text, groups) => groups?.length ? groups.filter(g => hasAny(text, g)).length / groups.length : null;

// Bump when grading rules change; rescore.mjs stamps it so runs can be compared.
// 3: "replaces X" counts as a change note, and "afternoon" no longer counts as the old start time "noon".
export const GRADER_VERSION = 3;

const REVISION_WORDS = /\b(changed|change|from|instead|replaced|replaces|replacing|replace|no longer|was|were|previously|originally|superseded|dropped|rather than|used to|updated|now|moved|rescheduled|migrat\w*|legacy|former|earlier|initially|cancel+ed|not)\b|->|\u2192|=>/i;
const ARROW = /->|\u2192|=>|\b(?:was|were|from|instead of|replaced|used to be)\b/i;
// "Catering: none -> Greenfield" or "permit added" introduces a fact; it does not replace one the user first gave.
const ADDITION = /\b(?:none|nothing|not given|not set|unknown|n\/a)\s*(?:->|\u2192|=>)|\badded\b/i;

// A superseded value only counts against the answer when it is stated without a change marker.
export function staleMentions(text, groups) {
  const sentences = String(text || '').split(/(?<=[.!?\n])\s+|\n+/);
  const hits = [];
  for (const group of groups || []) {
    const bad = sentences.some(s => hasAny(s, group) && !REVISION_WORDS.test(s));
    if (bad) hits.push(Array.isArray(group) ? group[0] : String(group));
  }
  return hits;
}

const KNOWN_LABELS = ['GOAL', 'CURRENT', 'DONE', 'REMAINING', 'CHANGED', 'UNCHANGED', 'RULED OUT', 'STILL OPEN'];

// Splits a labelled answer into sections. Only the probe's own labels start a section, so a bullet such as
// "- Date: 14 June" or "- Alder Arms: no step-free access" stays inside the section it belongs to.
export function sections(text, labels = ['DONE', 'REMAINING']) {
  const known = new Set([...KNOWN_LABELS, ...labels.map(l => l.toUpperCase())]);
  const bodies = {};
  let current = null;
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^[\s>*#_-]*([A-Za-z][A-Za-z ]{2,28}?)\s*[*_]*:\s*[*_]*(.*)$/);
    const label = m && known.has(m[1].trim().toUpperCase()) ? m[1].trim().toUpperCase() : null;
    if (label) { current = label; bodies[current] = m[2] + '\n'; } else if (current) bodies[current] += line + '\n';
  }
  const out = { done: null, remaining: null, bodies };
  const [a, b] = labels.map(l => l.toUpperCase());
  if (bodies[a] !== undefined && bodies[b] !== undefined) { out.done = bodies[a].trim(); out.remaining = bodies[b].trim(); }
  return out;
}

const dropLines = (text, test) => String(text).split('\n').filter(l => !test(l)).join('\n');

// truth: { goal, current, done, remaining, stale, labels, doneAlsoIn, remainingAnywhere }, each a list of groups.
// Goal and current are looked up in the whole answer. In a labelled answer a done item must be under the first
// label (or a section named in doneAlsoIn, e.g. CURRENT for a storage switch) and a remaining item under the second, so
// a finished feature listed only as remaining earns nothing. remainingAnywhere is for "unchanged" facts: the
// model may mention them anywhere except as an old-to-new change. Unlabelled answers are searched whole.
export function gradeProbe(text, truth) {
  const parts = {};
  const sec = sections(text, truth.labels);
  const f = (src, groups) => fraction(src, groups);
  const labelled = sec.done !== null;
  const own = (labelled ? [sec.done, ...(truth.doneAlsoIn || []).map(l => sec.bodies[l.toUpperCase()] || '')] : [text]).join('\n');
  const remText = !labelled ? text : truth.remainingAnywhere ? dropLines(text, l => sec.done.includes(l) && ARROW.test(l) && !ADDITION.test(l)) : sec.remaining;
  if (truth.goal?.length) parts.goal = f(text, truth.goal);
  if (truth.current?.length) parts.current = f(text, truth.current);
  if (truth.done?.length) parts.done = f(own, truth.done);
  if (truth.remaining?.length) parts.remaining = f(remText, truth.remaining);
  const stale = staleMentions(text, truth.stale);
  const values = Object.values(parts);
  const base = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  return {
    ...parts, staleMentions: stale, structured: sec.done !== null,
    score: Math.max(0, Math.round((base - 0.25 * stale.length) * 1000) / 1000),
    empty: !String(text || '').trim()
  };
}

export const check = (name, pass, weight = 1) => ({ name, pass: Boolean(pass), weight });

export function summariseChecks(checks) {
  const total = checks.reduce((a, c) => a + (c.weight ?? 1), 0);
  const passed = checks.reduce((a, c) => a + (c.pass ? (c.weight ?? 1) : 0), 0);
  return { passed, total, score: total ? Math.round(passed / total * 1000) / 1000 : null };
}
