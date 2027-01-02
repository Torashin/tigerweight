# NVIDIA cards

**The guide should work on an NVIDIA RTX card.** In most results I found, cards with 12 GB or more wrote faster than mine. Strata supports the RTX 20, 30, 40 and 50 series, and has a ready-made NVIDIA engine for Qwen4 IQ3_S, the version in [the guide](../guide.md).

**I haven't tested any of this myself.** My card is an AMD one. This page comes from Strata's documentation, its source code and results other people have published, all read on 26 December 2026 at version 0.2.44.

For a community test on a 16 GB RTX 5070 Ti, see [Qwen4 in T3 Code with Codex and Basalt](t3-qwen4.md).

## Before you start

1. **Update the graphics driver** with the NVIDIA app or from [nvidia.com/drivers](https://www.nvidia.com/drivers), then restart. Strata's normal NVIDIA engine needs driver 580 or newer.
2. **Follow the guide as written.** Strata picks the engine for your card. You don't need to install CUDA, NVIDIA's software for this kind of work.

| Your card | What to expect |
|---|---|
| RTX 20 to 50 series | Supported, with the ready-made engine |
| GTX 16 series | Not listed as supported |
| GTX 10 series | Experimental. It uses a separate engine, called CUDA 12. See Strata's [older cards page](https://github.com/Niko1221/Strata/blob/main/docs/OLDER_GPUS.md) |
| GTX 900 series and older | Not with the normal installer |

**Graphics memory:** Strata recommends 12 GB or more. An 8 GB card can work, but more of the model then sits in RAM, so [free RAM](ram-decides-speed.md) matters even more. With 24 GB, this version should fit on the card completely.

## Speeds other people got

These are all Qwen4 35B in Strata, but most are **other versions of it**, and most of the PCs had about twice my 32 GB of RAM or more. Some used a shorter context or a self-built engine. Use them as a rough idea only. Mine wrote at 83 to 97 tokens per second.

| Card | Version | RAM | System | Writing (tokens/s) |
|---|---|---|---|---|
| [RTX 5090, 32 GB](https://github.com/Niko1221/Strata/blob/main/docs/QWEN4_35B.md) | **IQ3_S, as in the guide** | not stated | not stated | 440 to 564 |
| [RTX 4090, 24 GB](https://github.com/Niko1221/Strata/tree/main/docs/bench-results/2026-12-04-community-rtx-4090-qwen4-35b-a3b-iq3-xxs-iq3xxs) | UD-IQ3_XXS | 128 GB | Windows 11 | 258 |
| [RTX 4080 Super, 16 GB](https://github.com/Niko1221/Strata/issues/10906) | GSQ-RCO Q4_K_S, a bigger version from the same makers | 64 GB | Windows 11 | 223 |
| [RTX 4070 Ti, 12 GB](https://github.com/Niko1221/Strata/tree/main/docs/bench-results/2026-12-06-standard-rtx-4070-ti-20261206T084831Z-8a415bcd) | UD-IQ4_XS | 64 GB | Windows | 157 |
| [RTX 4070, 12 GB](https://github.com/Niko1221/Strata/tree/main/docs/bench-results/2026-12-06-community-rtx-4070-qwen4-35b-a3b-ud-q4-k-xl) | UD-Q4_K_XL | 61 GB | Linux | 133 |
| [RTX 2080 Ti, 11 GB](https://github.com/Niko1221/Strata/tree/main/docs/bench-results/2026-12-04-community-rtx-2080-ti-qwen4-35b-a3b-q4km) | Q4_K_M | 110 GB | Linux inside Windows | 90 |
| [RTX 4070 Laptop, 8 GB](https://github.com/Niko1221/Strata/issues/8820) | UD-IQ4_XS | 31 GB | Windows 11 | 64, then mostly 16 to 27 after a Strata update |

A much bigger version, 28 GB with drafting off, wrote at only [21 on an RTX 5070 with 12 GB](https://github.com/Niko1221/Strata/tree/main/docs/bench-results/2026-12-06-community-rtx-5070-12gb-qwen4-ultra-loop).

The last row of the table is the closest to my PC's RAM. Its owner traced the drop to Strata keeping less of the model in RAM. It is the same lesson as [RAM decides the speed](ram-decides-speed.md).

## If the card gets overfull

An NVIDIA card can [spill](graphics-memory-spill.md) just as mine did: Windows moves part of the model into ordinary RAM, and writing slows to a crawl. Strata's own tests saw the same collapse on NVIDIA cards.

Work down this list, and stop when the speed is back:

1. Close programs that use graphics memory, then unload the model and load it again.
2. Check Strata's log. In the app, open **Settings**, **Engine**, **Diagnostics**, then **View logs**, and find the line containing `MiB of VRAM free with everything loaded`.
   - If it says `LOW` and suggests a number for `--vram-reserve-mib`, open **Expert settings**, put that number in **GPU memory for other apps (MiB)** and load the model again.
   - If it says to lower the context or close programs instead, do that.

   On my AMD card a higher number only made this engine slower, so don't raise it unless the log asks.
3. Tell the driver not to spill. With the model loaded, open Task Manager, then **Details**. Right-click `strata.exe` and choose **Open file location**, so you know which file it is. Then open **NVIDIA Control Panel**, **Manage 3D settings**, **Program Settings**, and add that file. Set **CUDA - Sysmem Fallback Policy** to **Prefer No Sysmem Fallback**. The model may then stop with an "out of memory" error where it used to slow down. If it does, set the policy back to **Driver Default**. An update can move `strata.exe`, so check this again afterwards.

**For people happy to edit files:** by default the engine can't see how much of the card other programs are using. On NVIDIA under Windows, a switch called `STRATA_VRAM_FREE` with the value `device` makes it look at the whole card. Strata [tested it](https://github.com/Niko1221/Strata/blob/main/docs/DETAILS.md) on an RTX 5090, together with a reserve of 1,500 MiB. To try it, set **GPU memory for other apps (MiB)** to 1500. Then choose **Open settings file** under **Expert settings**, keep a copy of the file, and add this inside its `"env": { }` section:

```json
"STRATA_VRAM_FREE": "device"
```

If other lines are already there, put a comma between them.

## A crash to know about

Some people report the engine stopping at random with a message such as `verify: layer 21 never rang`. One of them was using this same version of Qwen4 on an RTX 4080 Laptop card. Most of the detailed reports I read were from laptops. [The report](https://github.com/Niko1221/Strata/issues/8817) was still open on 26 December, with no confirmed fix.

The next message normally starts the engine again. Some people found that a long chat then crashed again, so try a new one. On Linux, the card sometimes needed a restart of the PC. If it keeps happening, add your details to that report.

## What carries over from my AMD card

| Part | On NVIDIA |
|---|---|
| The guide's steps, prompts and Codex settings | The same |
| [`trim-ram.ps1`](../tools/router/trim-ram.ps1) | Should work the same. It uses Windows, not the graphics driver |
| The [router](../tools/router/README.md) | Launch, status, reload and unload worked [with Basalt on an RTX 5070 Ti](t3-qwen4.md#separate-server-readiness-from-gpu-use). Automatic spill reload remains untested on that setup. Its automatic reload assumes a 16 GB card, so [change that number](../tools/router/README.md#optional-features) first |
| The router's `ROUTER_VRAM_SIZE_AT_LOAD` | Leave it off. Its numbers were measured on my card, and it doesn't act on the guide's model anyway |
| Any setting with `HIP` in its name, such as `STRATA_HIP_WMMA` | Ignore it. HIP is AMD's version of CUDA |
| Notes about ROCm | Ignore them. LM Studio and llama.cpp use CUDA on NVIDIA cards |
| My speeds, and the exact memory numbers | Measure your own |

## Tell me how it goes

If you run the guide on an NVIDIA card, please [open an issue](https://github.com/Torashin/tigerweight/issues) with your card, RAM, driver, Strata version and speed. A result that proves this page wrong is just as useful, and newer versions may well have overtaken it.
