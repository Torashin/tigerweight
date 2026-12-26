// Spill detection. A spill is when Windows moves engine VRAM pages into shared (system) memory; decode then runs over
// PCIe (Qwen4 fell from about 60 to 14 tok/s). Two signals:
//   decode: two responses in a row below cfg.slowRatio of the model's recent median decode rate;
//   vram:   two samples in a row with adapter dedicated within cfg.nearMiB of the card limit AND engine shared usage
//           cfg.sharedRiseMiB above its baseline (the first sample of the current engine process after its first answer).
// Pages demoted during load (adapter not near the limit) are caught only by the decode signal.

const HISTORY = 9;
const MIN_HISTORY = 3;
const MIN_DECODE_TOKENS = 64;

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function createSpillDetector(cfg) {
  const history = new Map();   // model -> recent decode rates (slow ones included, so a lasting slowdown becomes normal)
  let slowRun = 0;
  let nearRun = 0;
  let baseline = null;         // { pids, sharedMiB }
  let answered = false;        // the current engine has finished a response since the last load

  return {
    // -> null, or { reason } when this response makes two slow ones in a row.
    onDecode(model, tokPerSec, tokens) {
      if (!(tokPerSec > 0) || !(tokens >= MIN_DECODE_TOKENS)) return null;
      answered = true;
      const list = history.get(model) ?? [];
      const typical = list.length >= MIN_HISTORY ? median(list) : null;
      list.push(tokPerSec);
      if (list.length > HISTORY) list.shift();
      history.set(model, list);
      if (typical === null) return null;
      if (tokPerSec < typical * cfg.slowRatio) {
        slowRun += 1;
        if (slowRun >= 2) {
          slowRun = 0;
          return { reason: `decode ${tokPerSec.toFixed(1)} tok/s, below ${cfg.slowRatio} x median ${typical.toFixed(1)} twice in a row` };
        }
      } else {
        slowRun = 0;
      }
      return null;
    },

    // summary from gpu-counters.summarize -> null, or { reason }.
    onSample(s) {
      if (!s || !s.enginePids.length) {
        nearRun = 0;
        return null;
      }
      const pids = s.enginePids.join(',');
      if (baseline && baseline.pids !== pids) {
        baseline = null;    // a new engine process (lazy load after idle unload, or a restart)
        answered = false;
      }
      if (!baseline) {
        if (answered) baseline = { pids, sharedMiB: s.engineSharedMiB };
        return null;
      }
      const near = s.adapterDedicatedMiB >= cfg.cardMiB - cfg.nearMiB;
      const rise = s.engineSharedMiB - baseline.sharedMiB;
      if (near && rise >= cfg.sharedRiseMiB) {
        nearRun += 1;
        if (nearRun >= 2) {
          nearRun = 0;
          return { reason: `adapter dedicated ${s.adapterDedicatedMiB} MiB near the ${cfg.cardMiB} MiB limit and engine shared up ${rise} MiB` };
        }
      } else {
        nearRun = 0;
      }
      return null;
    },

    // After a start or restart: the next engine process gets a new baseline; the slow run starts again.
    reset() {
      slowRun = 0;
      nearRun = 0;
      baseline = null;
      answered = false;
    },

    median: model => median(history.get(model) ?? []),
    recent: model => [...(history.get(model) ?? [])],
  };
}
