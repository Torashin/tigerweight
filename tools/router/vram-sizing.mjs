// Size at load: before a start, set the profile's VRAM argument from the dedicated VRAM the desktop uses now.
// Strata's `runtime start` takes only a saved profile name (no argument override; saved-profile overrides cover serving
// settings only), so the router writes a derived run config with the one argument changed and starts it as the saved
// profile "<name>-sized". The source config is never edited.
//
// Every constant here was measured on one PC (RX 9060 XT 16 GB, 32 GB RAM, Windows 11, 14-17 December 2026) with
// Strata engines q4_lite 0.1.79 and inkling2 0.1.73. Check them again on other hardware or engine versions.
//
// Engines:
//   lite  (strata-q4-lite, `--vram-reserve` MiB): sizes experts once as hipMemGetInfo free minus the reserve. That free
//         figure ignores other processes (the engine log shows "card free before 12.44 GiB" on all 66 starts, 14-16 Dec,
//         with the desktop at 2.4 to 3.7 GB), so the reserve must hold the desktop: others + LITE_OVERHEAD + margin,
//         but never below LITE_MIN_RESERVE_MIB.
//   inkling (strata-inkling, `--vram-experts-gb`): takes the value verbatim with no free-memory bound, so
//         experts = card limit - others - INKLING_NON_EXPERT - margin, never above the profile's own value.
//   main  (strata.exe, `--vram-reserve-mib`): not sized. With a 3.6 GB desktop, raising the reserve from 1024 to 2048
//         and 3072 lowered decode from 35-40 to 29-32 and 24-25 tok/s (17 Dec), so no rule of this kind helps it.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

// Post-sizing allocations that come out of the lite reserve (MTP drafter about 1 GB, graphs, workspaces). Fits the
// measurements: reserve 5632 with a 3660 MiB desktop left about 900 MiB; 3584 with a 2400 MiB desktop was borderline.
export const LITE_OVERHEAD_MIB = 1100;
// Below this the engine's own allocations spill: 17 Dec, desktop 1.4 GB, reserve 3456 gave 42-46 tok/s with about
// 1 GB more engine shared memory than usual; 4608 and 5120 at the same desktop gave 52-72 tok/s.
export const LITE_MIN_RESERVE_MIB = 4608;
// Inkling's VRAM besides experts is 3745 MiB at 6K tokens and about 5030 at 44K (34 KB of K/V per token). Sizing for
// 44K cost too much speed: on 17 Dec at a 3.1 GB desktop, 7.1 GB experts gave 22.0 tok/s at 6K and 18.3 at 44K with
// no spill, while 7.6 gave 28.5 and 19.0 (a 440 MiB spill at 44K only). 4000 MiB (about 13K tokens) gives 7.6 at
// that desktop; the 900 MiB margin then keeps prompts up to about 28K tokens on the card.
export const INKLING_NON_EXPERT_MIB = 4000;
export const INKLING_MIN_EXPERTS_GB = 1;

export function engineKind(args) {
  if (args.includes('--vram-reserve')) return { kind: 'lite', flag: '--vram-reserve' };
  if (args.includes('--vram-experts-gb')) return { kind: 'inkling', flag: '--vram-experts-gb' };
  return { kind: 'main', flag: null };
}

export function argValue(args, flag) {
  const i = args.indexOf(flag);
  return i === -1 ? undefined : args[i + 1];
}

// -> { kind, flag, from, to, why } ; `to` is null when the engine is left alone.
export function sizedArg(args, othersMiB, cfg) {
  const { kind, flag } = engineKind(args);
  const from = flag ? argValue(args, flag) : undefined;
  if (kind === 'lite') {
    const reserve = Math.max(LITE_MIN_RESERVE_MIB, Math.ceil((othersMiB + LITE_OVERHEAD_MIB + cfg.marginMiB) / 64) * 64);
    return { kind, flag, from, to: String(reserve), why: `others ${othersMiB} + overhead ${LITE_OVERHEAD_MIB} + margin ${cfg.marginMiB} MiB, at least ${LITE_MIN_RESERVE_MIB}` };
  }
  if (kind === 'inkling') {
    const mib = cfg.cardMiB - othersMiB - INKLING_NON_EXPERT_MIB - cfg.marginMiB;
    // Never above the profile's value, tuned on 15 Dec as the most that stays on the card up to 44K tokens with a
    // 2.4 GB desktop (8.6 spilled there and halved decode).
    const gb = Math.min(Number(from), Math.max(INKLING_MIN_EXPERTS_GB, Math.floor((mib / 1024) * 10) / 10));
    return { kind, flag, from, to: gb.toFixed(1), why: `card ${cfg.cardMiB} - others ${othersMiB} - non-expert ${INKLING_NON_EXPERT_MIB} - margin ${cfg.marginMiB} MiB, at most ${from}` };
  }
  return { kind, flag, from, to: null, why: 'main engine: not sized (no calibrated rule)' };
}

const ARG_ARRAYS = ['args', 'args_written', 'args_derived', 'user_args'];

// A copy of the run config with `flag` set to `value` in every argument array that has it (so Strata does not read the
// change as a hand edit).
export function deriveRunConfig(cfg, flag, value) {
  const next = structuredClone(cfg);
  for (const key of ARG_ARRAYS) {
    const list = next[key];
    if (!Array.isArray(list)) continue;
    const i = list.indexOf(flag);
    if (i !== -1 && i + 1 < list.length) list[i + 1] = value;
  }
  return next;
}

export const sizedName = profile => `${profile}-sized`;

// Reads the saved profile and its run config, writes the derived config and makes sure "<name>-sized" is saved.
// Returns { runtime, decision }: runtime is the profile name to start (the original when nothing changes).
// io: { profilesDir, sizedDir, strata(args) } ; fs functions are injectable for tests.
export async function prepareSizedProfile(profile, othersMiB, cfg, io, fs = { readFile, writeFile, mkdir }) {
  const saved = JSON.parse((await fs.readFile(path.join(io.profilesDir, `${profile}.json`), 'utf8')).replace(/^﻿/, ''));
  const source = JSON.parse((await fs.readFile(saved.source_config, 'utf8')).replace(/^﻿/, ''));
  const decision = sizedArg(source.args, othersMiB, cfg);
  if (decision.to === null || decision.to === decision.from) return { runtime: profile, decision };

  const derivedPath = path.join(io.sizedDir, `${profile}.json`);
  await fs.mkdir(io.sizedDir, { recursive: true });
  await fs.writeFile(derivedPath, JSON.stringify(deriveRunConfig(source, decision.flag, decision.to), null, 2), 'utf8');
  const name = sizedName(profile);
  let exists = true;
  try {
    await fs.readFile(path.join(io.profilesDir, `${name}.json`), 'utf8');
  } catch {
    exists = false;
  }
  if (!exists) await io.strata(['profile', 'create', name, '--from-config', derivedPath, '--json']);
  return { runtime: name, decision };
}
