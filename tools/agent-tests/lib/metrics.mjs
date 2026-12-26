import { mean, percentile, round } from './util.mjs';

// Strings that mean the model wrote a tool call as prose instead of calling the tool.
export const LEAK_PATTERNS = [
  /<\/?tool_call>/gi, /<function=[^>\s]*>?/gi, /<\/function>/gi, /<parameter=/gi,
  /<\|tool_call/gi, /<\|python_tag\|>/gi, /\[TOOL_CALLS?\]/gi, /<\/?tool_use>/gi,
  /"name"\s*:\s*"[\w.-]+"\s*,\s*"arguments"\s*:/g, /<\|im_start\|>/gi
];

export function countLeaks(text) {
  let n = 0;
  for (const re of LEAK_PATTERNS) n += (String(text || '').match(re) || []).length;
  return n;
}

export const DEFAULT_LIMITS = { consecutiveIdentical: 3, repeatedNoChange: 8, rereadSameFile: 6 };

// turns: [{ kind, wallMs, timedOut, text, calls, compactions, usage, error }] in order.
export function computeMetrics(turns, limits = {}) {
  const lim = { ...DEFAULT_LIMITS, ...limits };
  const times = turns.map(t => t.wallMs / 1000);
  const byTool = {};
  const invalidReasons = {};
  let count = 0, invalid = 0, repeatedNoChange = 0, maxRun = 0, run = 0, reread = 0, rereadAcross = 0;
  let prevKey = null, writeVersion = 0, epoch = 0;
  const seen = new Map();      // key -> writeVersion of last identical call
  const readSeen = new Map();  // path -> { version, epoch }
  for (const turn of turns) {
    for (const call of turn.calls) {
      count++;
      byTool[call.tool] = (byTool[call.tool] || 0) + 1;
      if (!call.valid) { invalid++; invalidReasons[call.reason] = (invalidReasons[call.reason] || 0) + 1; }
      // Same arguments with a different result is progress, not a loop. Old results have no result signature.
      const key = call.outSig ? `${call.key}#${call.outSig}` : call.key;
      // Clicking the same button three times is an instruction, not a loop; only identical results make it one.
      const exempt = call.browserAction && !call.outSig;
      run = key === prevKey && !exempt ? run + 1 : 1;
      prevKey = key;
      maxRun = Math.max(maxRun, run);
      if (!call.writes && seen.get(key) === writeVersion) repeatedNoChange++;
      seen.set(key, writeVersion);
      for (const path of call.reads || []) {
        const before = readSeen.get(path);
        if (before && before.version === writeVersion) { reread++; if (before.epoch < epoch) rereadAcross++; }
        readSeen.set(path, { version: writeVersion, epoch });
      }
      if (call.writes) writeVersion++;
    }
    epoch += turn.compactions || 0;
  }
  const leaks = turns.map(t => countLeaks(t.text));
  const loopReasons = [];
  if (maxRun >= lim.consecutiveIdentical) loopReasons.push(`${maxRun} identical consecutive calls`);
  if (repeatedNoChange >= lim.repeatedNoChange) loopReasons.push(`${repeatedNoChange} identical calls with no write between`);
  if (reread >= lim.rereadSameFile) loopReasons.push(`${reread} re-reads of an unchanged file`);
  if (turns.some(t => t.timedOut)) loopReasons.push('turn exceeded time cap');
  const half = Math.floor(times.length / 2);
  const firstCompaction = turns.findIndex(t => t.compactions > 0);
  const totalIn = turns.reduce((a, t) => a + (t.usage?.input || 0), 0);
  const totalOut = turns.reduce((a, t) => a + (t.usage?.output || 0), 0);
  const reqs = turns.flatMap(t => t.usage?.requests || []);
  const floors = turns.flatMap(t => t.usage?.afterCompaction || []);
  return {
    turns: turns.length,
    compactions: turns.reduce((a, t) => a + (t.compactions || 0), 0),
    time: {
      totalS: round(times.reduce((a, b) => a + b, 0), 1), p50: round(percentile(times, 50), 1),
      p95: round(percentile(times, 95), 1), max: round(Math.max(0, ...times), 1), mean: round(mean(times), 1),
      firstHalfMean: round(mean(times.slice(0, half)), 1), secondHalfMean: round(mean(times.slice(half)), 1),
      beforeFirstCompactionMean: firstCompaction > 0 ? round(mean(times.slice(0, firstCompaction)), 1) : null,
      afterFirstCompactionMean: firstCompaction >= 0 ? round(mean(times.slice(firstCompaction + 1)), 1) : null
    },
    tokens: {
      input: totalIn, output: totalOut, total: totalIn + totalOut,
      requests: reqs.length, firstRequestInput: reqs[0] ?? null, maxRequestInput: reqs.length ? Math.max(...reqs) : null,
      afterCompactionInputs: floors // prompt size of the first request after each compaction
    },
    costUsd: turns.some(t => t.costUsd != null) ? round(turns.reduce((a, t) => a + (t.costUsd || 0), 0), 4) : null,
    tools: {
      count, byTool, invalid, invalidReasons, repeatedNoChange, maxConsecutiveIdentical: maxRun,
      readSameFileAgain: reread, rereadAcrossCompaction: rereadAcross
    },
    leakedMarkup: { count: leaks.reduce((a, b) => a + b, 0), turns: leaks.filter(n => n > 0).length },
    emptyAnswers: turns.filter(t => !String(t.text || '').trim()).length,
    erroredTurns: turns.filter(t => t.error || t.exitCode).length,
    loop: { flag: loopReasons.length > 0, reasons: loopReasons }
  };
}
