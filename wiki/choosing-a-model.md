# Choosing a model

**Qwen4 35B was the clear choice on my 16 GB card.** I tried about ten models. Inkling, the closest rival, scored about the same on questions, but Qwen4 wrote about three times as fast. It also did better on the long research job, 25.5 points to 19. The version I use finished long coding in 41 and 32 minutes, against 84.

*Tested with: Strata 0.2.31 to 0.2.35 and LM Studio 0.4.30, 10 to 26 December 2026. Newer versions may behave differently. [All versions](versions.md).*

Which *version* of Qwen4 to use was a closer call. Their scores are near enough to be chance, so I chose IQ3_S for its speed and smaller size.

A "build" is one compressed version of a model. Bits per weight says how hard it was squeezed: fewer bits make a smaller file and lose more detail.

## The four main builds

Strata engine 0.1.79 for Qwen4 and 0.1.73 for Inkling, Codex 0.177.4, 16 to 18 December 2026.

| | Qwen4 Compact | Qwen4 UD-IQ4_XS | **Qwen4 GSQ-RCO IQ3_S** | Inkling 2 Mini IQ3_S |
|---|---|---|---|---|
| Bits per weight | about 2.1 | 4.25 | 3.5 | not recorded |
| Writing (tokens/s) | 69 | 87 | **93** | 32 |
| Writing after a 30K prompt | 56 | 81 | **98** | 29 |
| Reading a prompt (tokens/s) | 1,300 | 1,900 | **2,040** | 850 |
| Everyday questions, of 30 | 18.5 | 22.0 | 19.5 | 21.5 |
| Unseen questions, of 20 | 13.75 | 13.5 | 14.5 | 14.0 |
| Long coding, of 39 | 38, 38 | 38, 38 | 38, 38 | 37 |
| Long coding, minutes | 27, 60 | 37, 23 | 41, 32 | 84 |
| Long research, of 25.5 | 25.5 | 25.5 | 25.5 | 19 |
| Long office task, of 33 | 33 | 33 | 33 | 32 |
| Browser, of 12.5 | 12 | 12 | 12.5 | 12.5 |

The question scores are the mean of two runs, each marked by two AI graders who didn't know which model wrote the answer. Long coding was run twice for each Qwen4 build. The other tasks were run once. [Testing models](testing-models.md) explains them. On 2 January 2027 I corrected two office scores by a point each, after finding [a fault in my marking](testing-models.md#the-test-was-wrong).

Read it with three warnings:

- **Scores:** the same build could differ by 3.5 points between its two everyday runs. A gap of two or three points proves nothing.
- **Speed:** Compact was measured on 17 December. The other two Qwen4 builds were measured on the 18th, after a restart and a graphics driver update. UD-IQ4_XS itself read prompts faster on the 18th, so the update or restart may explain part of the lead over Compact.
- **Instructions:** the Qwen4 builds had a short general instruction. Inkling had none.

I tried UD-IQ4_XS and IQ3_S under the same conditions, so that speed comparison is fairer. IQ3_S is also the smaller file, 16.6 GB against 19.1.

## Is a bigger file better?

Usually by less than I expected. Three pairs, tested alike:

| Smaller build | Bigger build | Result |
|---|---|---|
| Qwen4 Compact | Qwen4 UD-IQ4_XS | 18.8 and 15.0 of 30 everyday; 10.3 and 11.5 of 20 unseen |
| Gemma 4 26B IQ3_XXS | Gemma 4 26B QAT Q4_0 | 15 and 14 of 20, through OpenClaw |
| Gemma 4 12B QAT (4-bit) | Gemma 4 12B Q8 (8-bit) | 13 and 14 of 20 |

The 8-bit Gemma didn't fit at 64K context. It [spilled](graphics-memory-spill.md) 3.3 GB and took 28 minutes for a test the 4-bit build finished in 9.

The same 4-bit Gemma has 14 in the next table, because I marked it more strictly here. QAT means the maker trained the model to work at 4 bits. That is my best guess at why it keeps up.

## LM Studio and llama.cpp builds

Twenty questions, one run each, 10 to 12 December 2026, with LM Studio 0.4.30 and its ROCm runtime 2.86.1. These aren't the same twenty as in the table above.

| Build | Full marks | Partial | Failed | Total time | Peak card memory (GiB) |
|---|---|---|---|---|---|
| Inkling 2 Mini IQ3_XXS | 18 | 2 | 0 | 17m 34s | 14.4 |
| Gemma 4 26B IQ3_XXS | 17 | 3 | 0 | 24m 23s | 13.5 |
| Qwen3.8 27B Condensed | 15 | 5 | 0 | 33m 13s | 14.0 |
| **Gemma 4 12B QAT** | 14 | 6 | 0 | **9m 10s** | **10.6** |
| Qwen3.6 35B | 14 | 6 | 0 | 30m 39s | 14.2 |
| Gemma 4 12B Q5 | 12 | 8 | 0 | 12m 01s | 12.0 |
| A third-party Gemma 4 12B Q4 | 10 | 5 | 5 | 6m 02s | 11.1 |

Inkling scored 17 with a different random seed. Gemma 4 26B scored 14 when I moved parts of it to the processor. The Strata builds of Qwen4 and Inkling both scored 15 on this set.

**Gemma 4 12B QAT is the one to try if you want simple setup or need graphics memory for other things.** It was weak as a coding agent, though. In one task it claimed to have checked its work, and the file couldn't be opened.

## Compared with a small cloud model

**Qwen4's programs passed about as many hidden tests as Claude Haiku 5.5's. Its code was harder to maintain.**

[SlopCodeBench](https://github.com/SprocketLab/slop-code-bench) gives a model a program to write, then changes the requirements stage by stage. Hidden tests check each stage. I used 5 of its problems, 26 stages in all, and ran each model twice on 26 December 2026. Qwen4 was on Strata engine 0.1.85:

- **Plain:** no extra rules or skills. Haiku ran in Claude Code and Qwen4 in Codex. I didn't record the Codex version.
- **With help:** both in Claude Code 2.1.356, with a short set of working rules, some automatic checks and [Matt Pocock's public coding skills](https://github.com/mattpocock/skills). Haiku could also change how long it thought. Qwen4 stayed on high.

| | Haiku, plain | Haiku, with help | Qwen4, plain | Qwen4, with help |
|---|---|---|---|---|
| Hidden tests passed, of 3,104 | 2,798 (90.1%) | 2,806 (90.4%) | 2,745 (88.4%) | 2,843 (91.6%) |
| Stages with every test passed, of 26 | 3 | 3 | 3 | 3 |
| Complexity packed into a few functions (lower is better) | 0.390 | 0.111 | 0.717 | 0.461 |
| Repetitive or wordy code (lower is better) | 0.244 | 0.268 | 0.445 | 0.249 |
| Blind code review of two programs, each of 10 | 5 and 7 | 8 and 8.5 | 4 and 3 | 3 and 5 |
| Time | 95 min | 98 min | 115 min | 177 min |

- **The help made code tidier.** Complexity fell for both models. The tests passed barely moved for Haiku.
- **Qwen4 passed 3 points more, but I can't say why.** It changed from Codex to Claude Code at the same time as it got the rules and skills. It also took about an hour longer. In later tests Qwen4 [thought much more in Claude Code](engines-and-apps.md#codex-or-claude-code), which may be part of it.
- **Haiku's code was still better** in the blind review, which was done by Claude Opus. The reviewer only read the code and didn't run it.

Each result is one run, so a gap of a point or two proves nothing. The code measures leave out the test files the models wrote. Qwen4's plain figures include a second try at one problem, after it stopped its own agent by accident.

## Tried and dropped

| Build | Why |
|---|---|
| Swift-Qwen4 IQ3_XXS | Fast (94 tokens/s) but 23 of 39 on long coding. One run, with a cap on its chat summaries that may have hurt it. |
| Qwen3.8 Flash-Next Coder IQ1_M | A 54 GB file. It wrote 11 tokens/s and ran out of time on all three tasks before I stopped it. |
| Devstral Small 2 IQ4_XS | A 30K prompt took 145 seconds at 32K context. |
| MiniCPM5 15B | 4 of 8 on simple tasks. |
| Inkling SQ-15 | Half the speed of Inkling IQ3_S, and reached my memory limit on a long document. |
| Qwen4 in LM Studio | One version ran out of RAM. A smaller one loaded only with a limited context. Strata ran it well. |

## What to do

1. Start with Qwen4 IQ3_S in Strata if you have 32 GB of RAM and an NVMe SSD.
2. Choose Gemma 4 12B QAT if you want something simpler and smaller.
3. Try two builds on your own work before trusting a table, including these.

## What this doesn't show

- Nothing here was tested on another card ([NVIDIA results from other people](nvidia.md#speeds-other-people-got)), or with less than 32 GB of RAM.
- The question sets are small and I wrote them for my own use.
- Scores from different graders or question sets can't be compared.
