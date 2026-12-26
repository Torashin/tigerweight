// When to restart the loaded profile. A spill reload waits until no request is in flight or queued, then for
// cfg.idleGraceMs more; a request arriving in that time cancels the wait. Automatic reloads are at most one per
// cfg.minReloadGapMs. /reload and /unload (runNow) wait for idle but skip the grace and the rate limit.
// The router supplies: isIdle() (nothing in flight, queued or switching), lock()/unlock() (hold new requests),
// restart(reason) (stop, start, rewarm; throws on failure), log, now, timers.

export function createReloadControl({ cfg, isIdle, lock, unlock, restart, log, now = Date.now, timers = { setTimeout, clearTimeout } }) {
  let pending = null;          // reason of a wanted automatic reload
  let graceTimer = null;
  let idleWaiters = [];
  let suppressedLogged = false;
  let lastReload = null;       // { reason, at, ok, ms, error }
  let lastAutoAt = -Infinity;

  const cancelGrace = () => {
    if (graceTimer) {
      timers.clearTimeout(graceTimer);
      graceTimer = null;
    }
  };

  async function run(reason, work) {
    lock();
    const started = now();
    try {
      await work(reason);
      lastReload = { reason, at: started, ok: true, ms: now() - started };
    } catch (error) {
      lastReload = { reason, at: started, ok: false, ms: now() - started, error: error.message };
      void log(`reload failed (${reason}): ${error.message}`);
    } finally {
      unlock();
    }
    onIdle();
    return lastReload;
  }

  // The router calls this whenever a request finishes or a switch ends (before it serves the queue).
  function onIdle() {
    if (!isIdle()) return;
    if (idleWaiters.length) {
      idleWaiters.shift()();       // one waiter takes the lock; the others wait for the next idle moment
      return;
    }
    tryAuto();
  }

  function tryAuto() {
    if (!pending || graceTimer || !isIdle()) return;
    if (now() - lastAutoAt < cfg.minReloadGapMs) {
      if (!suppressedLogged) {
        void log(`spill reload held by the rate limit (one per ${cfg.minReloadGapMs / 1000}s): ${pending}`);
        suppressedLogged = true;
      }
      graceTimer = timers.setTimeout(() => {
        graceTimer = null;
        tryAuto();
      }, lastAutoAt + cfg.minReloadGapMs - now());
      return;
    }
    graceTimer = timers.setTimeout(() => {
      graceTimer = null;
      if (!pending || !isIdle()) return;
      const reason = pending;
      pending = null;
      suppressedLogged = false;
      lastAutoAt = now();
      void log(`spill reload starting: ${reason}`);
      void run(`spill: ${reason}`, restart);
    }, cfg.idleGraceMs);
  }

  return {
    requestReload(reason) {
      if (!pending) void log(`spill detected: ${reason}`);
      pending = reason;
      tryAuto();
    },
    onIdle,
    // A request was accepted: an idle grace in progress is abandoned (the reload waits for the next idle moment).
    onBusy() {
      if (pending && graceTimer && now() - lastAutoAt >= cfg.minReloadGapMs) cancelGrace();
    },
    // After any start (switch or reload) the old spill reason no longer applies.
    clearPending() {
      pending = null;
      suppressedLogged = false;
      cancelGrace();
    },
    // /reload and /unload: wait for idle, then run `work` under the lock.
    async runNow(reason, work = restart) {
      if (!isIdle()) await new Promise(resolve => idleWaiters.push(resolve));
      cancelGrace();
      pending = null;
      return run(reason, work);
    },
    last: () => lastReload,
    pending: () => pending,
  };
}
