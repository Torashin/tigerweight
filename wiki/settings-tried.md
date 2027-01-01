# Settings I tried

**Memory settings mattered most. Several popular switches did nothing, and a few made things slower.** Test on your own PC before copying a number.

All results are from an RX 9060 XT 16 GB, Ryzen 7 5700X3D (8 cores) and 32 GB RAM on Windows 11, in December 2026. "Writing" is the speed of the answer and "reading" is the speed of taking in the prompt. Both are in tokens per second; a token is about three-quarters of a word.

## At a glance

| Setting | Result |
|---|---|
| Make Windows free RAM before loading | **Helped a lot** ([page](ram-decides-speed.md#the-trick-make-windows-let-go)) |
| Avoid overfilling the card | **Helped a lot** ([page](graphics-memory-spill.md)) |
| Let the engine use more RAM | **Helped**, by half or more |
| Model on an SSD, not a hard disk | **Helped a lot** |
| Drafting | **Helped a lot** on most models, up to nearly double. Slowed Inkling |
| `STRATA_HIP_WMMA=1` | Read prompts 23% faster |
| More processor threads | No gain; all 16 threads halved the speed |
| Newer engine version | No difference beyond 5% |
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

Same model, 18 December, one load each:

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

On Qwen4 in Strata, drafting raised writing from 9.8 to about 15.5. Those runs were on an overfull card, so **don't rely on that percentage**. It also takes about 0.4 GiB that could hold experts.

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

With DFlash2, Qwen4 still read a picture, called tools and recalled two codes from a prompt of 79,931 tokens. I haven't repeated the long scored jobs with it. A drafter shouldn't lower quality, because the big model checks every guess.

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
- **A maths library tuning file for a similar AMD card:** the library ignored it.
- **llama.cpp cache checkpoints:** no help for Gemma. They did help Inkling, where adding to an 11K chat fell from 28.0 to 6.3 seconds.

## Switches that helped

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
