// Joins the VRAM guard features for the router (explained in README.md): size at load, spill reload, cache rewarm
// and chat commands. The router keeps its own state and hands this module accessors:
//   router.isIdle(), router.lock(), router.unlock(), router.activeProfile(), router.modelOf(profile),
//   router.restart(profile) (stop the running profile, start it again; calls back runtimeFor and onStarted),
//   router.unload() (stop every profile), router.strata(args), router.log(message)
import { describeGuardConfig } from './guard-config.mjs';
import { startCounterSampler } from './gpu-counters.mjs';
import { prepareSizedProfile, sizedName } from './vram-sizing.mjs';
import { createSpillDetector } from './spill-detector.mjs';
import { createReloadControl } from './reload-control.mjs';
import { createStreamObserver } from './stream-stats.mjs';
import { createRewarmStore, rewarm } from './rewarm.mjs';
import { chatCommand, statusText } from './chat-commands.mjs';
import { trimRam } from './ram-trim.mjs';

export function createVramGuard({ cfg, router, upstream, profilesDir, sizedDir, startSampler = startCounterSampler, fetchFn = fetch, trim = trimRam }) {
  const log = router.log;
  const detector = createSpillDetector(cfg);
  const store = createRewarmStore();
  let lastSizing = null;
  let lastRewarm = null;

  const sampler = cfg.needsCounters
    ? startSampler({
      basalt: Boolean(router.basalt),
      intervalSeconds: cfg.sampleSeconds,
      log,
      onSample: summary => {
        if (!cfg.spillReload || !router.activeProfile()) return;
        const spill = detector.onSample(summary);
        if (spill) reloads.requestReload(spill.reason);
      },
    })
    : null;

  async function rewarmProfile(profile) {
    const entry = store.get(profile);
    if (!entry) {
      lastRewarm = { profile, skipped: 'no earlier request' };
      await log(`rewarm ${profile}: nothing to replay`);
      return;
    }
    const result = await rewarm(entry, { upstream, timeoutMs: cfg.rewarmTimeoutMs, fetchFn });
    lastRewarm = { profile, ...result };
    if (result.ok) store.expectCacheReport(profile);
    await log(`rewarm ${profile}: ${result.ok ? 'ok' : `failed ${result.status ?? ''} ${result.error}`} in ${result.ms} ms; input_tokens=${result.inputTokens ?? '?'} cached_tokens=${result.cachedTokens ?? '?'}`);
  }

  async function restartActive() {
    const profile = router.activeProfile() ?? router.basalt?.profile;
    if (!profile) throw new Error('no model is loaded');
    lastSizing = null;
    lastRewarm = null;
    await router.restart(profile);
    if (cfg.cacheRewarm) await rewarmProfile(profile);
  }

  const reloads = createReloadControl({
    cfg,
    isIdle: router.isIdle,
    lock: router.lock,
    unlock: router.unlock,
    restart: restartActive,
    log,
  });

  function reloadSummary(result) {
    if (!result.ok) return `Reload failed after ${(result.ms / 1000).toFixed(1)} s: ${result.error}`;
    const parts = [`Reloaded ${router.modelOf(router.activeProfile()) ?? router.activeProfile()} in ${(result.ms / 1000).toFixed(1)} s.`];
    if (lastSizing) parts.push(`Size at load: ${lastSizing.flag ?? 'no argument'} ${lastSizing.from ?? ''} -> ${lastSizing.to ?? 'unchanged'} (other programs ${lastSizing.othersMiB} MiB).`);
    if (lastRewarm?.skipped) parts.push(`Rewarm: skipped (${lastRewarm.skipped}).`);
    else if (lastRewarm) parts.push(`Rewarm: ${lastRewarm.ok ? `read ${lastRewarm.inputTokens ?? '?'} tokens in ${(lastRewarm.ms / 1000).toFixed(1)} s` : `failed (${lastRewarm.error})`}.`);
    return parts.join(' ');
  }

  // Whether the engine holds the model now: true, false, or null when its server gives no answer. The router's own
  // record isn't enough, because the engine can unload itself when idle, or exit, without the router hearing of it.
  async function isLoaded() {
    try {
      if (router.basalt) {
        const info = await router.basalt.health();
        return info ? info.loaded ?? null : false;
      }
      const response = await fetchFn(`${upstream}/health`, { signal: AbortSignal.timeout(3_000) });
      const { loaded } = await response.json();
      return typeof loaded === 'boolean' ? loaded : null;
    } catch {
      return null;
    }
  }

  return {
    describe: () => describeGuardConfig(cfg),

    // The profile names a switch must stop: each profile and, with sizing on, its derived "<name>-sized".
    runtimeNames: names => (cfg.sizeAtLoad ? names.flatMap(name => [name, sizedName(name)]) : names),

    // The saved profile to start for `profile` (its derived copy when sizing changes the argument).
    async runtimeFor(profile) {
      if (cfg.trimRamAtLoad) {
        try {
          const r = await trim();
          await log(`trim-ram ${profile}: ${r.trimmed} programs trimmed; RAM available ${r.available_gib_before} -> ${r.available_gib_after} GiB`);
        } catch (error) {
          await log(`trim-ram ${profile} failed, starting anyway: ${error.message}`);
        }
      }
      if (!cfg.sizeAtLoad) return profile;
      try {
        // Two samples: the first may have started before the old engine exited.
        await sampler.next();
        const sample = await sampler.next();
        if (!sample) {
          await log(`size-at-load ${profile}: no VRAM sample; starting the profile unchanged`);
          return profile;
        }
        const io = { profilesDir, sizedDir, strata: router.strata };
        const { runtime, decision } = await prepareSizedProfile(profile, sample.othersMiB, cfg, io);
        lastSizing = { ...decision, othersMiB: sample.othersMiB };
        await log(`size-at-load ${profile}: other programs ${sample.othersMiB} MiB (adapter ${sample.adapterDedicatedMiB}, engine ${sample.engineDedicatedMiB}); `
          + `${decision.kind} ${decision.flag ?? ''} ${decision.from ?? ''} -> ${decision.to ?? 'unchanged'} (${decision.why}); starting ${runtime}`);
        return runtime;
      } catch (error) {
        await log(`size-at-load ${profile} failed, starting the profile unchanged: ${error.message}`);
        return profile;
      }
    },

    onStarted() {
      detector.reset();
      reloads.clearPending();
    },

    onIdle: () => reloads.onIdle(),
    onBusy: () => reloads.onBusy(),

    observer: (api, stream) => (cfg.needsStreamStats ? createStreamObserver({ api, stream }) : null),

    // After a successful upstream response. kind: request-kind of a Responses request ('turn' | 'compaction' | 'title').
    async afterResponse({ profile, api, path, headers, payload, kind, stats }) {
      if (!profile || !stats) return;
      if (store.takeCacheReport(profile)) {
        await log(`rewarm check ${profile}: next request input_tokens=${stats.inputTokens ?? '?'} cached_tokens=${stats.cachedTokens ?? '?'}`);
      }
      if (cfg.cacheRewarm && kind === 'turn') store.remember(profile, { api, path, headers, body: payload, output: stats.output, at: Date.now() });
      if (stats.decodeTokS) {
        const spill = detector.onDecode(profile, stats.decodeTokS, stats.outputTokens);
        if (spill && cfg.spillReload) reloads.requestReload(spill.reason);
      }
    },

    command: (api, payload, headers) => (cfg.chatCommands ? chatCommand(api, payload, headers) : null),

    async runCommand(command) {
      // A single Basalt listener can outlive this router.
      const profile = router.activeProfile() ?? router.basalt?.profile;
      if (command === '/status') {
        return statusText({
          profile,
          model: profile ? router.modelOf(profile) : null,
          loaded: profile ? await isLoaded() : false,
          vram: sampler?.latest() ?? null,
          medianTokS: profile ? detector.median(profile) : null,
          recentTokS: profile ? detector.recent(profile) : [],
          lastReload: reloads.last(),
          pending: reloads.pending(),
          flags: describeGuardConfig(cfg),
        });
      }
      if (command === '/reload') {
        if (!profile) return 'No model is loaded, so there is nothing to reload.';
        return reloadSummary(await reloads.runNow('/reload'));
      }
      if (!profile) return 'No model is loaded.';
      const result = await reloads.runNow('/unload', () => router.unload());
      return result.ok ? `Unloaded ${router.modelOf(profile) ?? profile}. The next request loads its model again.` : `Unload failed: ${result.error}`;
    },

    stop: () => sampler?.stop(),
  };
}
