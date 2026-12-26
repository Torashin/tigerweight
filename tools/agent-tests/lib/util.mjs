import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

export const sha256 = data => createHash('sha256').update(data).digest('hex');
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Nearest-rank percentile; small samples (a dozen turns) make interpolation misleading.
export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p / 100 * sorted.length) - 1))];
}

export const mean = values => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;

// Key order must not change identity: models emit the same call with shuffled keys.
export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function parseJsonl(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* codex prints warnings between events */ }
  }
  return out;
}

export function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir, { recursive: true })) {
    const full = join(dir, name);
    if (statSync(full).isFile() && !/(^|[\\/])node_modules[\\/]/.test(name)) out.push(relative(dir, full).replaceAll('\\', '/'));
  }
  return out.sort();
}

// Text of the workspace files (small ones only) so final checks can be re-run later without the workspace.
export function snapshotFiles(dir, { maxFile = 20000, maxTotal = 200000 } = {}) {
  const out = {};
  let total = 0;
  for (const rel of listFiles(dir)) {
    if (/(^|\/)(\.git|legacy)\//.test(rel) || !/\.(md|txt|json|jsonl|js|mjs|cjs|csv|html?|ya?ml|log)$/i.test(rel)) continue;
    const text = readFileSync(join(dir, rel), 'utf8');
    if (text.length > maxFile || total + text.length > maxTotal) continue;
    out[rel] = text; total += text.length;
  }
  return out;
}

export const readText = file => { try { return readFileSync(file, 'utf8'); } catch { return null; } };
export const round = (n, d = 3) => n == null ? null : Math.round(n * 10 ** d) / 10 ** d;

// A grader that runs `node --test` inside a test run would otherwise be treated as a subtest and always exit 0.
export const cleanEnv = extra => { const e = { ...process.env, ...extra }; delete e.NODE_TEST_CONTEXT; return e; };
