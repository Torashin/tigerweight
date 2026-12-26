// Drives one scenario: scripted turns, probes after each new compaction, checks, metrics.
import { GRADER_VERSION, gradeProbe, summariseChecks } from './grade.mjs';
import { computeMetrics } from './metrics.mjs';
import { buildScores } from './scores.mjs';
import { listFiles, snapshotFiles } from './util.mjs';

const clip = (s, n) => String(s || '').length > n ? String(s).slice(0, n) + '...[cut]' : String(s || '');
// writes, reads, kind and outSig are kept so rescore.mjs can recompute loop metrics without the live trace.
const summariseCall = c => ({
  tool: c.tool, valid: c.valid, reason: c.reason, key: clip(c.key, 200),
  kind: c.kind, writes: c.writes, reads: c.reads?.length ? c.reads : undefined, browserAction: c.browserAction || undefined, outSig: c.outSig
});

function toRecord(kind, id, run) {
  return {
    kind, id, wallMs: run.wallMs, timedOut: run.timedOut, exitCode: run.exitCode, error: run.error,
    text: run.text || '', calls: run.calls || [], compactions: run.compactions || 0, usage: run.usage, costUsd: run.costUsd ?? null
  };
}

// runTurn(cfg, { prompt, ws, sessionId, timeoutMs }) is injected so tests can use a fake.
export async function runScenario(scenario, o) {
  const { cfg, ws, runTurn, log = () => {} } = o;
  const turnTimeoutMs = (o.turnTimeoutS ?? 900) * 1000;
  const deadline = o.maxMinutes ? Date.now() + o.maxMinutes * 60000 : Infinity;
  const probeOn = o.probe !== false && scenario.probe !== false && scenario.probePrompt;
  const setup = await scenario.setup(ws);
  const ctx = { ...setup, ws, answers: {}, toolsUsed: new Set() };
  const turns = [], probes = [], graded = [], checkpoints = [];
  let sessionId = null, compactions = 0, probed = 0, aborted = null, lastScriptIndex = -1;

  const exec = async (kind, id, prompt, fresh) => {
    if (fresh) sessionId = null;
    log(`[${kind}] ${id} ...`);
    const run = await runTurn(cfg, { prompt, ws, sessionId, timeoutMs: turnTimeoutMs });
    sessionId = run.threadId || sessionId;
    const rec = toRecord(kind, id, run);
    turns.push(rec);
    compactions += rec.compactions;
    for (const c of rec.calls) ctx.toolsUsed.add(c.tool);
    log(`    ${(rec.wallMs / 1000).toFixed(1)}s calls=${rec.calls.length} compactions=${rec.compactions}${rec.timedOut ? ' TIMEOUT' : ''}`);
    return rec;
  };

  try {
    const script = scenario.turns.slice(0, o.maxTurns ?? Infinity);
    for (let i = 0; i < script.length; i++) {
      if (Date.now() > deadline) { aborted = `time budget of ${o.maxMinutes} min used up before turn ${script[i].id}`; break; }
      const turn = script[i];
      const prompt = typeof turn.prompt === 'function' ? turn.prompt(ctx) : turn.prompt;
      const rec = await exec('task', turn.id, prompt, turn.newSession);
      ctx.answers[turn.id] = rec.text;
      lastScriptIndex = i;
      if (turn.grade) {
        const checks = turn.grade(rec.text, ctx);
        graded.push({ turn: turn.id, checks, ...summariseChecks(checks) });
      }
      if (turn.check) {
        const checks = turn.check(ws, ctx);
        checkpoints.push({ afterTurn: turn.id, checks, ...summariseChecks(checks) });
      }
      // Reference driver: its window is huge, so compaction is requested at fixed points instead of forced by a low limit.
      if (o.compactEvery && (i + 1) % o.compactEvery === 0 && i < script.length - 1) await exec('compact', `compact-after-${turn.id}`, '/compact', false);
      if (probeOn && compactions > probed && probed < (o.maxProbes ?? 4)) {
        probed = compactions;
        const pr = await exec('probe', `probe-after-${turn.id}`, scenario.probePrompt, false);
        const grade = gradeProbe(pr.text, scenario.truthAt(i));
        probes.push({ afterTurn: turn.id, compactionsSoFar: compactions, probeToolCalls: pr.calls.length, grade, text: clip(pr.text, 6000) });
      }
    }
    const finalChecks = await scenario.finalChecks(ctx);
    return finish({ scenario, cfg, ws, turns, probes, graded, checkpoints, finalChecks, aborted, lastScriptIndex, o });
  } finally {
    await ctx.close?.();
  }
}

function finish({ scenario, cfg, ws, turns, probes, graded, checkpoints, finalChecks, aborted, o }) {
  const metrics = computeMetrics(turns, o.limits);
  return {
    scenario: scenario.name, model: cfg.model, date: new Date().toISOString(), aborted,
    config: { ...cfg, overrides: cfg.overrides || [] },
    metrics,
    scores: buildScores({ metrics, graded, finalChecks, probes, turnCount: turns.length }),
    graderVersion: GRADER_VERSION,
    probes, graded, checkpoints, finalChecks, finalSummary: summariseChecks(finalChecks),
    workspaceFiles: listFiles(ws).slice(0, 200),
    workspaceSnapshot: snapshotFiles(ws),
    turns: turns.map(t => ({ ...t, text: clip(t.text, 1500), calls: t.calls.map(summariseCall) }))
  };
}
