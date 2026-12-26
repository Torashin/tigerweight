#!/usr/bin/env node
// Usage: node tools/agent-tests/rescore.mjs <result.json|dir>...
// Recomputes metrics, probe grades and (where the data allows) final checks from saved results with the
// current grader and rewrites the scores in place. The first rescore keeps the old numbers under `scoresOriginal`.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { GRADER_VERSION, gradeProbe, summariseChecks } from './lib/grade.mjs';
import { computeMetrics } from './lib/metrics.mjs';
import { buildScores } from './lib/scores.mjs';
import { normalizeCall } from './lib/trace.mjs';
import { byName } from './scenarios/index.mjs';

// Saved calls keep only `tool` and `key` ("tool:" + canonical args, cut at 200 chars); rebuild the arguments.
export function argsFromKey(tool, key) {
  const payload = key.slice(tool.length + 1);
  if (tool === 'apply_patch') return payload;
  try { return JSON.parse(payload); } catch { /* cut at 200 chars */ }
  const m = payload.match(/"(?:cmd|command)":"((?:[^"\\]|\\.)*)/);
  if (!m) return null;
  try { return { cmd: JSON.parse(`"${m[1]}"`) }; } catch { return { cmd: m[1] }; }
}

// Re-derives validity and write/read classification with the current rules. Calls saved by newer runs
// already carry writes/reads/outSig and only need their validity re-checked.
export function reviveCall(c) {
  const args = argsFromKey(c.tool, c.key);
  const fresh = normalizeCall({ name: c.tool, args: args ?? undefined, rawArgs: args === null ? c.key.slice(c.tool.length + 1) : undefined });
  const truncated = args === null || (typeof args === 'object' && c.key.length >= 200 && c.key.endsWith('[cut]'));
  // Output-based rejections cannot be re-derived; a cut key cannot be re-validated, so only the known `ref`/`target` case is repaired.
  let { valid, reason } = c;
  if (c.reason !== 'rejected_by_codex') {
    if (!truncated) ({ valid, reason } = fresh);
    else if (/^missing:ref$/.test(c.reason || '') && /"target":/.test(c.key)) { valid = true; reason = null; }
  }
  return { ...c, valid, reason, kind: fresh.kind, writes: truncated && c.writes !== undefined ? c.writes : fresh.writes,
    reads: c.reads ?? fresh.reads, browserAction: c.browserAction ?? fresh.browserAction };
}

function regradeProbes(result, scenario) {
  const order = scenario.turns.map(t => t.id);
  return result.probes.map(p => {
    const i = order.indexOf(p.afterTurn);
    if (i < 0 || !scenario.truthAt) return p;
    const grade = gradeProbe(p.text, scenario.truthAt(i));
    // A saved answer cut at the clip limit loses its later sections, so it may not score below the grade of the full text.
    const clipped = /\.\.\.\[cut\]$/.test(p.text);
    const score = clipped ? Math.max(grade.score, p.grade.score) : grade.score;
    return { ...p, grade: { ...grade, score, textClipped: clipped || undefined } };
  });
}

async function replayFinalChecks(result, scenario) {
  if (!scenario.finalReplay) return null;
  const toolsUsed = new Set(result.turns.flatMap(t => t.calls.map(c => c.tool)));
  if (scenario.finalReplay === 'tools') return scenario.finalChecks({ ws: null, toolsUsed });
  if (!result.workspaceSnapshot) return null;
  const ws = mkdtempSync(join(tmpdir(), 'rescore-'));
  try {
    for (const [rel, text] of Object.entries(result.workspaceSnapshot)) { mkdirSync(dirname(join(ws, rel)), { recursive: true }); writeFileSync(join(ws, rel), text); }
    return await scenario.finalChecks({ ws, toolsUsed });
  } finally { rmSync(ws, { recursive: true, force: true }); }
}

export async function rescore(result) {
  const scenario = byName(result.scenario);
  if (!scenario) return result;
  const out = { ...result };
  out.scoresOriginal ??= { scores: result.scores, metrics: result.metrics, probeGrades: result.probes.map(p => p.grade), finalChecks: result.finalChecks, finalSummary: result.finalSummary };
  const turns = result.turns.map(t => ({ ...t, calls: t.calls.map(reviveCall) }));
  const keepLeaks = result.scoresOriginal?.metrics ?? result.metrics; // saved answer text is cut, so leak counts come from the live run
  const fresh = computeMetrics(turns, result.config?.limits);
  out.metrics = { ...fresh, leakedMarkup: keepLeaks.leakedMarkup, emptyAnswers: keepLeaks.emptyAnswers };
  out.turns = turns;
  out.probes = regradeProbes(result, scenario);
  const replayed = await replayFinalChecks(result, scenario);
  out.finalChecksRescored = replayed !== null;
  if (replayed) { out.finalChecks = replayed; out.finalSummary = summariseChecks(replayed); }
  out.scores = buildScores({ metrics: out.metrics, graded: out.graded, finalChecks: out.finalChecks, probes: out.probes, turnCount: turns.length });
  out.graderVersion = GRADER_VERSION;
  return out;
}

if (import.meta.url === `file:///${process.argv[1].replaceAll('\\', '/')}`) {
  const files = [];
  const walk = p => statSync(p).isDirectory() ? readdirSync(p).forEach(n => walk(join(p, n))) : p.endsWith('.json') && files.push(p);
  process.argv.slice(2).forEach(walk);
  for (const f of files) {
    const r = JSON.parse(readFileSync(f, 'utf8'));
    if (!r.scenario || !r.scores || !r.turns) continue;
    const out = await rescore(r);
    writeFileSync(f, JSON.stringify(out, null, 2) + '\n');
    const o = out.scoresOriginal.scores, n = out.scores;
    console.log(`${f}: checks ${o.checks}->${n.checks}, probes ${o.probes}->${n.probes}, invalid ${out.scoresOriginal.metrics.tools.invalid}->${out.metrics.tools.invalid}, loop ${out.scoresOriginal.metrics.loop.flag}->${out.metrics.loop.flag}${out.finalChecksRescored ? '' : ' (final checks kept)'}`);
  }
}
