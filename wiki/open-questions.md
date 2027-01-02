# Open questions

**Most of these results come from one PC and one or two runs, so there is plenty left to check.** If you test one of these, please open an issue with the date, your card, RAM, driver, app and engine versions, and number of runs. A result that disagrees with mine is just as useful.

Some of what follows came from older software, and may have changed already. [What was tested with what](versions.md) gives the versions.

## Quick to test

| Question | What I know so far | How to test it |
|---|---|---|
| Which RAM setting matters, `STRATA_RAM_KEEP_GIB` or `STRATA_RESIDENT_HEADROOM_GIB`? | I only tested the current pair together | Change one at a time, two loads each |
| How much free RAM is enough? | Windows showed 12 GiB before the slow load and 18 GiB before the fast one, one load each | Try 14, 15, 16 and 17 GiB |
| How much does trimming RAM first help when real programs fill the PC? | It took Qwen4 from about 60 to about 90 tokens/s, but [that test](ram-decides-speed.md#does-the-script-help-on-a-full-pc) filled the RAM with an idle dummy program | Open your usual programs, then load with and without it |
| How much does drafting help Qwen4 in Strata? | +55%, but on an overfull card | Repeat with free memory |
| Is `STRATA_HIP_WMMA=1` still 23% faster at reading? | Same problem | Same |
| Are [8,192-token chunks](settings-tried.md#prompt-chunk-size) safe on other AMD cards in Windows? | No crash on mine so far. An RX 7900 XTX crashed with an old engine | Read a few prompts of 30,000 tokens or more, and watch Windows' committed memory in Task Manager |
| Does ROCm still misread free memory on Windows? | It did in LM Studio's runtime 2.86.1 | Run `llama-server --list-devices` while a model is loaded |

## Needs more time

- **Is 128K really faster than a short window?** Two runs averaged 18 minutes against 33 for four short-window runs. One of those four took only 21. See [Long chats](long-chats.md).
- **What happens above 128K?** Not tested.
- **Do checking instructions still harm long coding jobs on the build I use now?** I tested them on an older one. See [Instructions and thinking](instructions-and-thinking.md).
- **What made Qwen4 do better in the second [coding test](choosing-a-model.md#compared-with-a-small-cloud-model)?** The app, the rules and the skills all changed together. Qwen4 in Claude Code with none of the extras would help to separate them.
- **Why does Qwen4 write so much more in Claude Code than in Codex on long coding jobs?** Replacing Claude Code's instructions [closed the gap on shorter jobs](engines-and-apps.md#codex-or-claude-code), but not there. Its longer tool descriptions could be part of it. I've chosen Codex, so I don't plan to test this further.
- **Is Brilliance worth switching to?** It [read twice as fast as Strata](engines-and-apps.md#brilliance-and-caldera) and scored the same in two agent tests. Searching for tools, browser and desktop work, and days of ordinary use are untested. Strata has also become faster at reading since, with [bigger chunks](settings-tried.md#prompt-chunk-size).
- **Would a bigger card make several agents at once worthwhile?** On my 16 GB card [it was slower](settings-tried.md#several-agents-at-once) in every Strata setup I tried, and no faster in Brilliance. 24 or 32 GB might change that.
- **Does the guide work as well on NVIDIA?** I have no NVIDIA card. [This page](nvidia.md) is built from other people's results.
- **What does a card with different memory need?** Every number here is from 16 GB of graphics memory and 32 GB of RAM.

## Things I can't explain

- **Two of five summaries missed the cache** in my first test of it. The next six all hit.
- **One RAM test was slow with plenty of RAM.** It is load 6 in [RAM decides the speed](ram-decides-speed.md).
- **Prompt reading jumped from about 1,270 to 1,900 tokens/s** between 17 and 18 December, with the same model and settings. The PC had restarted with a new graphics driver in between. I didn't test which one did it.
- **The same settings put 6.5 to 8.0 GiB of the model on the card** in different loads.
- **Swift-Qwen4 failed the long coding test** (23 of 39) after doing as well as Qwen4 Compact on the shorter automatic tests. A cap on its summaries may be the reason. I ran it once.

## Faults that need confirming

- **The driver reset.** My [explanation](windows-troubleshooting.md#the-driver-reset-an-explanation-i-havent-tested) is unproven. Testing it can reset your graphics driver, so save your work first.
- **Retrying broken tool requests.** The [fix](tool-calling.md#tool-requests-that-arrive-as-plain-text) passes its own tests. I haven't seen it rescue a real one.
- **OpenCode sub-agents without tools.** I found the likely cause but didn't rerun the job that failed.
- **Pictures shrunk twice.** The [fix](screenshot-coordinates.md) worked for one tool and one model. The same check should apply to others.

## Waiting for the Strata project

I sent both of the [fixes in my fork](https://github.com/Torashin/Strata/tree/integrate/upstream-v0.2.49) to Strata on 2 January 2027: [found tools](https://github.com/Niko1221/Strata/pull/13329) and [retry text](https://github.com/Niko1221/Strata/pull/13330). They are based on version 0.2.49 and hadn't been reviewed when I wrote this.
