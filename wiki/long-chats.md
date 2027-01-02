# Long chats

**The slow moments in a long chat were the summaries, not the length.** Letting the model hold more text before it summarises, and caching the summary request, helped. Clever tricks to make it think less did not.

*Tested with: Strata 0.2.31 with engine 0.1.79, and Codex 0.177.4, 15 to 18 December 2026, unless a line says otherwise. Newer versions may behave differently. [All versions](versions.md).*

## Terms

- **Token:** a piece of a word, about three-quarters of one on average.
- **Context:** how many tokens the model can hold at once.
- **Compaction:** when the context is nearly full, the coding agent asks the model for a summary and continues from that.
- **Prompt cache:** the engine keeps what it has already read, so it only reads what is new.

## What made turns slow

I timed 47 turns from three long test chats: Qwen4 Compact in Codex 0.177.4, 15 December 2026.

| Turns | Average time |
|---|---|
| With a compaction | 147 seconds |
| Without | 34 seconds |

Each compaction took about 65 seconds, and two-thirds of that was reading the whole chat again. Writing stayed at 67 to 73 tokens/s however long the chat was, up to 28K tokens.

Limiting the output of tools wouldn't have helped. Half of the tool results were under 130 tokens.

## Caching the summary

The engine re-read everything because the summary request started differently from the chat. Strata has a setting for this. In your run configuration, set `codex_compaction_cache` to `true`.

| | Compactions | Seconds each |
|---|---|---|
| Off | 12 | 33 to 84 |
| On, first test | 5 | 18, 18 and 30 when it worked; 85 and 243 when it didn't |
| On, with my final settings | 6 | **13 to 17** |
| On, with thinking set to `none` for the summary | 6 | 52 to 69 |

Turning thinking off changes the start of the prompt, so the cache is lost. Leave the thinking level the same for the whole chat. I don't know why two of the first five missed.

## A bigger context

The long coding test has 16 turns and 39 checks, and the requirements change as it goes. I ran it with Qwen4 IQ3_S on 18 December. The agent compacts at the point given.

*Strata engine 0.1.79, Codex 0.177.4.*

| Codex compacts at | Engine context | Minutes | Compactions | Score |
|---|---|---|---|---|
| 30K tokens | 48K | 40.5 and 32.1 | 11 and 8 | 38 and 38 |
| 30K tokens | 128K | 20.7 and 38.2 | 5 and 11 | 38 and 38 |
| **118K tokens** | 128K | **17.4 and 19.5** | **1 and 1** | 38 and 38 |

The two long-window runs were the fastest, and the average time fell from 33 minutes to 18. One short-window run took only 20.7 minutes, so don't expect it to halve every job.

**Both programs must be told.** The second row had a 128K engine, but Codex still compacted at 30K.

Could the model use all that text? I put ten facts in a prompt, eight at the start and two in the middle, with up to 121K tokens of real project text, then asked about them. It got 10 of 10 in all 15 trials. That is an easy kind of question, so it shows no limit rather than proving there isn't one.

The cost was smaller than I expected: about 1 GiB of graphics memory. Short answers came at 86 to 106 tokens/s at every context size from 48K to 128K. Free RAM matters more; see [Settings I tried](settings-tried.md#context-size). Reading a prompt of 122,000 tokens from nothing took 56 seconds on 2 January 2027, with engine 0.1.101 and [bigger chunks](settings-tried.md#prompt-chunk-size).

## Keep the start of the chat the same

The cache works from the start of the prompt up to the first difference. In a 23.7K-token chat, a normal follow-up began in 0.38 seconds. When I added text to an earlier part, the follow-up took 23.6 seconds. In LM Studio with Gemma at about 50K tokens, a new message took 6 seconds and an edit near the start took 82 to 105.

So don't put a clock, a changing status line or fresh notes at the top of the prompt.

The cache is also lost when a model reloads. With Inkling, the [router](../tools/router/README.md) can send the last prompt again after a reload. In one test the next answer began in 0.7 seconds, against 15.2 without. It gave no gain on Qwen4 Compact.

## What didn't work

One long coding run each, against 27 minutes for the same setup without the change. Every coding run that finished scored 38 of 39.

| Idea | Result |
|---|---|
| Cap thinking at 1,500 tokens after each tool result | 80.5 minutes |
| Make the model keep a state file, enforced by a hook | 68.3 minutes. The research test went from 6 minutes to 34 |
| Add a note when the model repeats itself | Never triggered; 72.6 minutes |
| A custom summary prompt | No gain |
| Cap the summary at 1,200 tokens | Summary cut off three times in a row; I stopped the run |
| Cap the summary at 2,000 tokens | Two of six cut off in one run |

**These times don't rank the ideas.** The note that never triggered took 72.6 minutes, so the same settings can take 27 or 73. They show only that nothing gave a clear gain.

With no cap, I counted 43 summaries. None was cut off and none took over two minutes, though one ran to 8,834 tokens. I now use no cap.

## What to do

1. Set the context to 128K in the engine **and** in the agent, if your model supports it.
2. Turn on `codex_compaction_cache` if you use Strata with Codex.
3. Don't change instructions, tools or thinking level in the middle of a chat.
4. Start a new chat for a new job.

## What this doesn't show

- Nothing above 128K was tested.
- Claude Code has summarised only four chats in my tests, [all without trouble](engines-and-apps.md#claude-code).
- The long coding test is one kind of work. Two runs per row is few, when the same settings vary this much.
