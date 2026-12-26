// Flags for the VRAM guard features (explained in README.md). Every feature is off unless its flag is "1".
//   ROUTER_VRAM_SIZE_AT_LOAD=1     size the profile's VRAM argument from the desktop's current VRAM use before each start
//     ROUTER_VRAM_MARGIN_MIB=900         dedicated VRAM left free under the card limit
//     ROUTER_VRAM_CARD_MIB=15900         adapter dedicated use at which Windows starts moving pages to shared memory
//   ROUTER_VRAM_SPILL_RELOAD=1     restart the profile between messages when a spill is seen
//     ROUTER_VRAM_SAMPLE_S=3             seconds between VRAM counter samples
//     ROUTER_SPILL_SLOW_RATIO=0.5        decode below this share of the model's recent median counts as slow
//     ROUTER_SPILL_NEAR_MIB=300          adapter dedicated within this of the card limit counts as "near"
//     ROUTER_SPILL_SHARED_RISE_MIB=256   engine shared growth over its post-load baseline that counts as rising
//     ROUTER_RELOAD_IDLE_MS=5000         idle time after the last response before a spill reload starts
//     ROUTER_RELOAD_MIN_GAP_S=600        at most one automatic reload per this many seconds
//   ROUTER_CACHE_REWARM=1          after a router reload or /reload, replay the model's last conversation with 1 output token
//     ROUTER_REWARM_TIMEOUT_S=240        give up on the replay after this long
//   ROUTER_CHAT_COMMANDS=1         a user message of exactly /status, /reload or /unload is answered by the router
//   ROUTER_TRIM_RAM_AT_LOAD=1      before each start, move idle program memory out of RAM (ram-trim.mjs)

const flag = value => value === '1';
const number = (value, fallback, min = 0) => {
  const n = Number(value ?? fallback);
  return Number.isFinite(n) && n >= min ? n : fallback;
};

export function loadGuardConfig(env = process.env) {
  const cfg = {
    sizeAtLoad: flag(env.ROUTER_VRAM_SIZE_AT_LOAD),
    spillReload: flag(env.ROUTER_VRAM_SPILL_RELOAD),
    cacheRewarm: flag(env.ROUTER_CACHE_REWARM),
    chatCommands: flag(env.ROUTER_CHAT_COMMANDS),
    trimRamAtLoad: flag(env.ROUTER_TRIM_RAM_AT_LOAD),
    marginMiB: number(env.ROUTER_VRAM_MARGIN_MIB, 900),
    cardMiB: number(env.ROUTER_VRAM_CARD_MIB, 15900, 1024),
    sampleSeconds: number(env.ROUTER_VRAM_SAMPLE_S, 3, 1),
    slowRatio: number(env.ROUTER_SPILL_SLOW_RATIO, 0.5),
    nearMiB: number(env.ROUTER_SPILL_NEAR_MIB, 300),
    sharedRiseMiB: number(env.ROUTER_SPILL_SHARED_RISE_MIB, 256),
    idleGraceMs: number(env.ROUTER_RELOAD_IDLE_MS, 5000),
    minReloadGapMs: number(env.ROUTER_RELOAD_MIN_GAP_S, 600) * 1000,
    rewarmTimeoutMs: number(env.ROUTER_REWARM_TIMEOUT_S, 240, 1) * 1000,
  };
  // The counter sampler serves sizing, spill detection and /status; decode tracking serves spill detection and /status.
  cfg.needsCounters = cfg.sizeAtLoad || cfg.spillReload || cfg.chatCommands;
  cfg.needsStreamStats = cfg.spillReload || cfg.cacheRewarm || cfg.chatCommands;
  cfg.enabled = cfg.sizeAtLoad || cfg.spillReload || cfg.cacheRewarm || cfg.chatCommands || cfg.trimRamAtLoad;
  return cfg;
}

export function describeGuardConfig(cfg) {
  if (!cfg.enabled) return 'off';
  const on = ['sizeAtLoad', 'spillReload', 'cacheRewarm', 'chatCommands', 'trimRamAtLoad'].filter(key => cfg[key]);
  return `${on.join(',')} margin=${cfg.marginMiB}MiB card=${cfg.cardMiB}MiB`;
}
