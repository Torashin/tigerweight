# Settings I tried

**Memory settings mattered most. Several popular switches did nothing, and a few made things slower.** Test on your own PC before copying a number.

*Tested with: Strata engines 0.1.73 to 0.1.101, and LM Studio's ROCm runtime 2.86.1 for the smaller models, 9 December 2026 to 2 January 2027. Most sections name their own. Newer versions may behave differently. [All versions](versions.md).*

All results are from an RX 9060 XT 16 GB, Ryzen 7 5700X3D (8 cores) and 32 GB RAM on Windows 11, in December 2026 and January 2027. "Writing" is the speed of the answer and "reading" is the speed of taking in the prompt. Both are in tokens per second; a token is about three-quarters of a word.

## At a glance

| Setting | Result |
|---|---|
| Make Windows free RAM before loading | **Helped a lot** ([page](ram-decides-speed.md#the-trick-make-windows-let-go)) |
| Avoid overfilling the card | **Helped a lot** ([page](graphics-memory-spill.md)) |
| Let the engine use more RAM | **Helped**, by half or more |
| Model on an SSD, not a hard disk | **Helped a lot** |
| Drafting | **Helped a lot** on most models, up to nearly double. Slowed Inkling |
| Read prompts in chunks of 8,192 tokens (`--prefill 8192`) | Read long prompts 11 to 12% faster ([see the warning](#prompt-chunk-size)) |
| `STRATA_HIP_WMMA=1` | Read prompts 23% faster |
| Several agents at once (`"parallel": 2` or `3`) | **Slower** than letting them take turns, often by half, in Strata. No gain in Brilliance ([why](#several-agents-at-once)) |
| More processor threads | No gain; all 16 threads halved the speed |
| Newer engine version | 0.1.101 read long prompts over 50% faster than 0.1.85. Earlier updates made no difference beyond 5% |
| `STRATA_SH_STREAM=1` | Up to 21% slower |
| Bigger locked table in RAM (`--ram-reserve-mib 6144`) | Slower loads, no gain |

## RAM the engine leaves free

A mixture-of-experts model is made of many small blocks called experts. Strata keeps some on the card and copies others to RAM. `STRATA_RESIDENT_HEADROOM_GIB` is the RAM it leaves free after that copy.

Qwen4 UD-IQ4_XS, engine 0.1.79, 17 December:

| Headroom (GiB) | Loads | Writing | Reading 8K | Writing after 30K |
|---|---|---|---|---|
| 8 (engine's choice) | 4 | 50 | 811 | 52 |
| 6 | 1 | 75 | 927 | 70 |
| 5 | 1 | 79 | 962 | 70 |
| 4 | 2 | 80 | 1,272 | 69 |

Going from 8 to 4 left about 4.5 GiB of RAM free, down from 8.5. Most of the gain in writing came with the first step.

I now use 1, with `STRATA_RAM_KEEP_GIB` at 3. I tested that pair only together. See [RAM decides the speed](ram-decides-speed.md).

## Processor threads

Same model, engine 0.1.79, 18 December, one load each:

| `--pool-workers` | Writing, mean of two |
|---|---|
| 7 (default) | 87 |
| 8 | 80 |
| 11 | 76 |
| 15 | 44 |

Reading speed didn't change. The workers keep spinning while they wait, so extra ones probably compete with the thread that feeds the card. That is my explanation, not a measurement. Inkling's `--cpu-threads` made no difference at 8, 11 or 15.

## Drafting

A small helper model guesses the next few tokens, and the big model checks them in one go. Right guesses save time and wrong ones waste it. Strata calls Qwen4's version MTP. Inkling's version is DSpark.

| Model and program | Without | With | Guesses accepted |
|---|---|---|---|
| Gemma 4 12B QAT, llama.cpp | 37 | **70** | 58% |
| Gemma 4 26B, 64K context, llama.cpp | 28 | 36 | 66% |
| Qwen3.6 35B, LM Studio | 32 | 37 | 58% |
| Qwen3.8 27B, LM Studio | 23 | 41 | not logged |
| Inkling, 2 draft tokens, llama.cpp | **44** | 29 | 45% |
| Inkling, 7 draft tokens, llama.cpp | **44** | 16 | 17% |

These are medians of six 500-token replies, 9 to 10 December, with LM Studio's ROCm runtime 2.86.1. LM Studio itself couldn't use a drafter that comes as a separate file, so those rows ran in its `llama-server` directly.

On Qwen4 in Strata (engine 0.1.79, 15 December), drafting raised writing from 9.8 to about 15.5. Those runs were on an overfull card, so **don't rely on that percentage**. It also takes about 0.4 GiB that could hold experts.

Longer drafts weren't always better. At 16K context Gemma 26B wrote 57 tokens/s with two draft tokens and 43 with five. I settled on three.

### DFlash2 or MTP for Qwen4

**DFlash2 wrote code about 28% faster than MTP, and was about level on everything else.** It is now my default.

| Qwen4 IQ3_S, tokens/s | MTP, engine 0.1.85 | MTP, engine 0.1.101 | **DFlash2, engine 0.1.101** |
|---|---|---|---|
| Writing prose | 89 | 96 | 102 |
| Writing code | 118 | 128 | **164** |
| Writing after an 18,852-token prompt | 99 | 111 | 110 |
| Reading that prompt | 1,435 | 2,267 | 2,255 |

Code probably gains most because it is easier to guess. The newer engine helped too: it read a long prompt more than 50% faster than the old one.

These are averages of two loads each on 1 January 2027, run in the order 0.1.85, 0.1.101, DFlash2, DFlash2, 0.1.101, 0.1.85. Each load wrote two pieces of prose, one of code and one summary. A download ran throughout, and other tests overlapped some loads. The gap on code is clear in every load. The gap on prose is small enough to be chance. The figures are in [drafter-test.csv](data/drafter-test.csv).

With DFlash2, Qwen4 still read a picture, called tools and recalled two codes from a prompt of 79,931 tokens. A drafter shouldn't lower quality, because the big model checks every guess.

The long scored jobs agree. All of these used DFlash2 and engine 0.1.101, on 2 January 2027. Coding was run twice and the rest once:

| Job | Now | December, older engine |
|---|---|---|
| Long coding, of 39 | 38, 38 | 38, 38 |
| Long office task, of 33 | 33 | 33 |
| Long research, of 25.5 | 25.5 in 2.2 minutes | 25.5 in 10 minutes |
| Browser, of 12.5 | 12 in 2.1 minutes | 12.5 in 2.4 minutes |

Don't credit DFlash2 with the faster research run. December's run summarised the chat three times because its limit was 24,000 tokens. This one never needed to, and the engine and Codex were newer too. Research and browser also used 8,192-token prompt chunks. The coding and office jobs used 4,096.

## Prompt chunk size

Strata reads a long prompt in chunks. Bigger chunks mean fewer trips, a bit like carrying the shopping in with bigger bags. They also borrow more of the card while it reads. **I now use 8,192 instead of 4,096.**

| `--prefill` | 4,096 | **8,192** | 16,384 |
|---|---|---|---|
| Reading about 20,700 tokens | 2,232 | 2,487 | 2,580 |
| Reading about 59,500 tokens | 2,262 | 2,528 | 2,660 |
| Time to read those 59,500 | 26.3 s | 23.5 s | 22.4 s |
| Writing | 109 | 112 | 112 |

These are averages of two loads each, with Qwen4 IQ3_S, DFlash2 and engine 0.1.101, on 2 January 2027 in Strata 0.2.49. I ran them in the order 4,096, 8,192, 16,384, then back again. The figures are in [chunk-test.csv](data/chunk-test.csv).

- **Where you'd notice it:** a long prompt the engine hasn't seen before. Short prompts and follow-up questions took about the same time.
- **Why not 16,384:** each time, the engine warned that 130 MiB of graphics memory had [spilled into RAM](graphics-memory-spill.md). It didn't slow these tests, but it leaves no room for anything else on the card.
- **Strata warns about 8,192 on AMD cards in Windows.** In October, chunks that big [crashed an old engine on an RX 7900 XTX](https://github.com/Niko1221/Strata/issues/1630), while 7,500 and below were stable. In December, someone with the same kind of card ran 16,384 for 8.5 hours on a newer engine without that crash. Mine hasn't crashed, and it read prompts of 116,000 and 122,000 tokens at 8,192 while Windows' memory use rose by about 2 GB, not the 70 GB in that report. That isn't long-term proof. If yours crashes on long prompts, go down to 6,144, where Strata's own automatic choice stops on AMD cards in Windows.

To change it, open your [run configuration file](ram-decides-speed.md#what-to-do), find `"--prefill"` in the `"args"` list and change the number on the next line. Keep a copy of the file, and load the model again afterwards.

## Several agents at once

Strata normally serves one request at a time, and the rest wait their turn. With `"parallel": 2` or more it gives each agent its own slot and writes for all of them together. That sounds faster, because the parts of the model they share are only read once. **On my 16 GB card it was slower in every setup I tried, and usually much slower.**

I ran one, two and three pretend agents. Each read about 11,000 tokens, then wrote three answers of up to 400 tokens with a two-second "tool call" between them.

| Tokens per second, all agents together | 1 agent | 2 agents | 3 agents |
|---|---|---|---|
| **Taking turns, two loads** | 60 and 63 | **80 and 73** | **87 and 76** |
| 2 slots | 26* | 33 | 34 |
| 3 slots | 48 | 31 | 31 |
| 2 slots, 64K context | 33* | 37 | 42 |
| 2 slots, 64K context, no drafting in the slots | 59 | 50 | not run |
| 2 slots, 32K context | 55 | 38 | not run |

*These wrote less than half as much as the others, so most of their time went on reading and waiting. Don't compare them.

**Drafting for several agents at once seems to be the main problem.** Turning it off in the slots gave the best two-slot result, though still a slower one than taking turns. My guess is that the extra drafted tokens need many more experts from RAM.

Room on the card matters less than I expected. At 128K context each slot takes 1.5 GiB, and two slots cut the experts kept there from about 5,700 blocks to 3,100. But at 32K the card held about 5,700 again, and two agents were just as slow.

**Taking turns already works well.** While one agent waits for a tool, another uses the model. Three agents finished in about 42 seconds, against 20 for one. Strata's [own guide](https://github.com/Niko1221/Strata/blob/main/docs/BATCHING.md) also advises one at a time on a single 16 GB card.

These are one load each, apart from the first row, on 2 January 2027, with Strata 0.2.49, engine 0.1.101 and DFlash2. The agents were scripts, not Codex or Claude Code, and all rows used 8,192-token chunks. The figures are in [parallel-agents-test.csv](data/parallel-agents-test.csv).

### The same test in Brilliance

**No gain there either, but no loss.** Brilliance gives all the agents one shared pool of memory on the card, where Strata sets aside a full-size space for each.

| Seconds until all had finished | Together | Taking turns |
|---|---|---|
| 1 agent | 17.7 and 17.2 | |
| 2 agents | 25.2 and 28.1 | 29.0 and 25.0 |
| 3 agents | 43.1 | 41.8 |

With two agents, each way won once. With three together, one agent waited 31 seconds for its first word. Three agents taking turns needed about 42 seconds in Strata too.

This was one load of Brilliance 2026.12.31 with its own version of Qwen4 (IQ4R-V4) and DFlash2, on 2 January 2027. It allowed three requests at once, sharing room for 102,680 tokens. Every agent wrote the same amount. The figures are in the same file as Strata's.

## Context size

The context is how much text the model can hold at once. A bigger one uses graphics memory that could hold experts. Qwen4 IQ3_S, engine 0.1.79, 18 December, one load each:

| Context | Experts on the card (GiB) |
|---|---|
| 48K | 7.78 |
| 64K | 7.55 |
| 96K | 7.14 |
| 128K | 6.73 |

Short answers came at 86 to 106 tokens/s at every size. Two other loads at 48K gave 6.53 and 7.98 GiB. So **one load can differ from the next by as much as the whole context change**. I use 128K, for the reasons in [Long chats](long-chats.md).

## Switches that hurt or did nothing

- **`STRATA_SH_STREAM=1`:** writing fell from 50 to 39.5 on UD-IQ4_XS. No change on Compact (71.2 and 70.8).
- **Engine 0.1.75.1, 0.1.76 and 0.1.79:** within 5% of each other. One check of 0.1.85 gave 89 tokens/s, against 93 on 0.1.79 two days earlier. The later [0.1.101 was faster](#dflash2-or-mtp-for-qwen4).
- **`--ram-reserve-mib 6144` instead of 12288 (Compact engine):** locked a 20 GiB table in RAM and left almost none free. Loads took 53 to 62 seconds, against 23 to 29 in six of eight runs. Writing was no faster.
- **The RX 9070's tuning file:** Strata includes a file that helps AMD's maths library pick routines for that card. I made the engine load it on my 9060 XT, but none of its entries worked here. Two loads each way gave the same speeds.
- **A larger staging buffer (256 slots):** no faster, or slightly slower, in one load with each chunk size.
- **Keeping 1,536 MiB of the card free instead of 1,024 (`--vram-reserve-mib`):** about 7% slower at writing, in one load. Reading was no faster. This was on a quiet PC, where the card wasn't overfull.
- **llama.cpp cache checkpoints:** no help for Gemma. They did help Inkling, where adding to an 11K chat fell from 28.0 to 6.3 seconds.

## Switches that helped

These are all from mid-December 2026. The Strata ones used engine 0.1.79, or 0.1.73 for Inkling, and I haven't repeated them on a newer one.

- **`STRATA_HIP_WMMA=1`:** reading rose from 1,072 to 1,320, two runs each on an 8,118-token prompt. Writing didn't change. It is for this generation of AMD card. The log says it is off by default on Windows until it has been tested more. These runs were also on an overfull card.
- **Reading the model file once before loading:** cut one Inkling load from 94 to 22 seconds. Windows then has the file in RAM. It only helps if RAM is free.
- **An NVMe SSD:** Qwen4 wrote 68 tokens/s from the SSD and 27 from a hard disk. A download was also running during the hard disk test.
- **Picture reader on the processor:** saved 2,383 MiB of graphics memory with one llama.cpp model. Reading a picture took 17.7 seconds, up from 13.0.

## What to do

1. Free RAM and graphics memory first. Nothing else here comes close.
2. Leave the thread count alone.
3. Try drafting on and off with your own model.
4. Change one setting at a time, and repeat the first setting at the end. [Testing models](testing-models.md) says why.

## What this doesn't show

- Many rows are one load. Treat differences under about 10% as nothing.
- Raw logs weren't kept for the Qwen4 drafting, WMMA and `--ram-reserve-mib` tests.
- Other cards may behave differently, above all NVIDIA ones, which use different code. See [NVIDIA cards](nvidia.md).
