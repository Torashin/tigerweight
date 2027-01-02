#!/usr/bin/env node
// Usage: node tools/agent-tests/compare.mjs <result.json|dir>... > table.md
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function collect(paths) {
  const files = [];
  const walk = p => statSync(p).isDirectory() ? readdirSync(p).forEach(n => walk(join(p, n))) : p.endsWith('.json') && files.push(p);
  paths.forEach(walk);
  return files.map(f => ({ file: f, ...JSON.parse(readFileSync(f, 'utf8')) })).filter(r => r.scenario && r.scores);
}

const fmt = x => x === null || x === undefined ? '-' : typeof x === 'number' ? String(x) : String(x);

// Claude Code runs use another agent harness and tool names, so they are context, not like-for-like scores.
export const label = r => r.config?.driver !== 'claude' ? r.model : r.config.claudeHome ? `${r.model} (Claude Code)` : `**REFERENCE** ${r.model} (Claude Code)`;

export function table(results) {
  const head = ['scenario', 'model (driver)', 'checks', 'probes (per compaction)', 'compactions', 'turn s p50/p95/max', 'later vs earlier mean s', 'calls', 'invalid', 'repeat/reread', 'leaks', 'loop', 'tokens', 'cost USD'];
  const rows = results.sort((a, b) => a.scenario.localeCompare(b.scenario) || a.model.localeCompare(b.model)).map(r => {
    const m = r.metrics, s = r.scores;
    return [r.scenario, label(r), `${s.checksPassed} (${fmt(s.checks)})`, s.probeCount ? `${fmt(s.probes)} (${s.probeTrend.join(', ')})` : '-', m.compactions,
      `${fmt(m.time.p50)}/${fmt(m.time.p95)}/${fmt(m.time.max)}`, `${fmt(m.time.secondHalfMean)} vs ${fmt(m.time.firstHalfMean)}`,
      m.tools.count, m.tools.invalid, `${m.tools.repeatedNoChange}/${m.tools.readSameFileAgain}`, m.leakedMarkup.count,
      m.loop.flag ? 'LOOP: ' + m.loop.reasons.join('; ') : 'no', fmt(m.tokens.total || null), fmt(m.costUsd)];
  });
  const md = [head, head.map(() => '---'), ...rows].map(r => `| ${r.join(' | ')} |`).join('\n');
  return results.some(r => r.config?.driver === 'claude' && !r.config.claudeHome) ? md + '\n\nREFERENCE rows ran through Claude Code (different harness, tool names and compaction), so tool counts, invalid calls and timings are not like-for-like with Codex rows.' : md;
}

if (import.meta.url === `file:///${process.argv[1].replaceAll('\\', '/')}`) {
  const results = collect(process.argv.slice(2));
  console.log(results.length ? table(results) : 'No result files found.');
}
