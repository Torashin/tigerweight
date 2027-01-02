# Instructions and thinking

**Telling the model to check its work raised its scores on short questions, and wrecked some long coding jobs.** A fixed limit on thinking was useful with Gemma, but only one of several similar-looking settings was obeyed.

*Tested with: Strata 0.2.31 with engine 0.1.79 and Codex 0.177.4 for the instructions, LM Studio 0.4.30 for the thinking limits, 10 to 17 December 2026. Newer versions may behave differently. [All versions](versions.md).*

## Custom instructions

I tried short, general instructions with Qwen4 Compact in Codex 0.177.4 on 16 and 17 December 2026. One version included two lines asking the model to check: "prefer checking over guessing" and "check your answer against each part".

| | No instruction | With the checking lines | Same, without them | Checking lines at the start of each turn only |
|---|---|---|---|---|
| Everyday questions, of 30 | 18.8 | **22.8** | 18.5 | 20.3 |
| Unseen questions, of 20 | 10.3 | 13.3 | **13.8** | **13.8** |
| Long coding, of 39 | 38 | **30** | 38, 38 | 38, **23** |
| Long coding, minutes | 32 | 100 | 27, 60 | 56, 83 |
| Tool calls in long coding | 136 | 373 | 91, 169 | 113, 81 |

Question scores are the mean of two runs with two AI graders. Each number for long coding is one run.

With the checking lines, the long job made nearly three times as many tool calls and compacted 19 times instead of 6. (Compaction is when the agent summarises a full chat and continues.) My reading is that the model kept re-checking, filled its context, and lost track. Writing speed was the same in every run, so a slow card wasn't the cause.

It may depend on the build. Another Qwen4 build, UD-IQ4_XS, scored 38 of 39 in 23 minutes with a similar instruction, but it also had a cap on its summaries.

### Tuning to a test doesn't carry over

An instruction tuned on the everyday questions raised that score from 15.0 to 20.3 with UD-IQ4_XS. On questions it hadn't been tuned on, the score went from 11.5 to 10.5. Keep some questions back that you never tune on.

### What I use now

This short general instruction, without the checking lines. When I want a check, I ask for it in that message.

> Answer the question that was asked, at the length it needs. When the user sets a length, format, count or scope, follow it exactly.
> Keep what you know separate from what you are inferring. Do not present a guess as fact; if the cause of something is unclear from what you have, say so and say what would settle it.
> Do not make up specifics: names, numbers, dates, quotes, file paths, function or API names, or sources. If something you need is missing, say what is missing or ask.
> Stick to decisions already made in the conversation unless the user reopens them.

## Thinking limits

Many models write hidden reasoning before they answer. A thinking budget is a limit on it. Without one, a long think can use up the whole output allowance and leave no answer.

### Which setting is obeyed

LM Studio 0.4.30 with ROCm runtime 2.86.1, tested on Gemma on 10 December. For the first row I asked for 128 tokens of thinking and it stopped at 127.

| Setting | Where | Works? |
|---|---|---|
| `thinking_budget_tokens` | `/v1/chat/completions` | **Yes** |
| `reasoning_budget` | `/v1/chat/completions` | Ignored |
| `reasoning.max_tokens` | `/v1/chat/completions` | Ignored |
| `reasoning_effort` | `/v1/chat/completions` | Didn't limit Gemma |
| `reasoning_budget` | `/api/v1/chat` | Yes |
| Reasoning budget in the model's saved settings | LM Studio | Yes |
| `--reasoning-budget` as a load option | LM Studio | Dropped without a warning |

Even the setting that works isn't a guarantee. Inkling once reported 9,755 thinking tokens with a budget of 2,048, and took 272 seconds. Set a limit on total output and on time as well.

### How much is enough

Gemma 4 12B QAT on eight hard questions:

| Budget | Correct | Ran out of room | Median time |
|---|---|---|---|
| None (8,192 output tokens) | 11 of 16 | 5 | 153 s |
| **2,048** | **14 of 16** | 0 | **76 s** |
| 4,096 | 7 of 8 | 1 | 133 s |
| Thinking off | 5 of 8 | 0 | 13 s |

Inkling got 8 of 8 with a budget of 2,048 and a request to be concise, in one pass. I didn't test those two changes apart. A budget of 128 gave a wrong answer.

On easy questions thinking bought almost nothing. Scores went from 16 to 17 of 17, while the median answer went from 5 to 20 seconds with Gemma 12B and from 6 to 67 with Qwen3.6.

### Ideas that didn't pay off

- **Letting the model choose its own budget:** 1 of 2 correct, against 2 of 2 with a fixed budget.
- **One role to think and another to check:** failed both questions that a single pass had answered. The checker rejected the drafts and didn't say how to fix them.
- **Planning before acting:** the same 8 of 8, in 435 seconds instead of 385.
- **More thinking for sums:** with a budget of 8,192, Inkling took 227 seconds on a 60-row ledger and got it wrong. When it wrote a small Python script instead, it was right in 61 seconds.

All of these were small tests, with one try per question.

## What to do

1. Keep standing instructions short and general.
2. Don't tell the model to check everything. Name the check you want, for example "run the tests before you finish".
3. Try a thinking budget of 2,048 with small models, plus an output limit of 4,096.
4. Prove that your limit works. Set it to 128 and count the thinking tokens.
5. For arithmetic, ask for a script or give the model a calculator.
6. If answers come back empty, raise the output limit first. Thinking has probably used it up.

In Strata, don't switch thinking off partway through a chat. It [loses the prompt cache](long-chats.md#caching-the-summary).

## What this doesn't show

- The instruction results are from one model family in one agent.
- The long coding score varies little but its time varies a lot, so the failures (30 and 23) are stronger evidence than the minutes.
- I haven't repeated the instruction comparison on IQ3_S, the build I use now.
