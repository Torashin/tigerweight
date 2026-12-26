import { GRADER_VERSION, summariseChecks } from './grade.mjs';
import { mean, round } from './util.mjs';

// The `scores` block of a result file, derived from metrics, per-turn grades, probes and final checks.
export function buildScores({ metrics, graded, finalChecks, probes, turnCount }) {
  const taskScore = summariseChecks([...graded.flatMap(g => g.checks), ...finalChecks]);
  const probeScores = probes.map(p => p.grade.score);
  return {
    checks: taskScore.score, checksPassed: `${taskScore.passed}/${taskScore.total}`,
    probes: probes.length ? round(mean(probeScores)) : null, probeCount: probes.length, probeTrend: probeScores,
    validCalls: metrics.tools.count ? round(1 - metrics.tools.invalid / metrics.tools.count) : null,
    cleanTurns: round(1 - metrics.leakedMarkup.turns / Math.max(1, turnCount)),
    loopFree: !metrics.loop.flag,
    graderVersion: GRADER_VERSION
  };
}
