# Tigerweight

**Make your gaming PC punch above its weights!**

A practical guide to running big AI models on a 16 GB graphics card, with ready-to-use tools and real test results.

How good can a local AI model get on an ordinary gaming PC? This project set out to answer that by testing different models, apps and settings to find the best combination.

This repo shares what I learnt along the way, and gives you an [easy-to-follow guide](guide.md) to building the same setup on your own PC. My card is AMD, and the guide covers [NVIDIA cards](wiki/nvidia.md) too.

The best so far (January 2027) is Qwen4 35B running in Strata. It writes prose at about 100 tokens per second and code at about 160, even though the whole model doesn't fit on the graphics card. (A token is about three-quarters of a word.) Much of that speed came from settings, and an AI did most of the work of finding them.

## What I found

**1. An AI can tune your AI.** I had Claude and Codex read the logs, change one setting at a time, measure the result and fix faults in the code. In one day, the same model on the same PC went like this:

| Qwen4 Compact, 15 December | Tokens per second |
|---|---|
| Without a drafter | 10 |
| With a drafter | 15 |
| With more of the graphics card left free as well | 67 |

The answer wasn't always the obvious one. The last step put *less* of the model on the card.

**2. Strata is very good with the right model.** [Strata](https://github.com/Niko1221/Strata) splits a big model between the graphics card, RAM and SSD. With Qwen4 it made a 16 GB card feel much bigger.

**3. Qwen4 was the clear choice.** I tried about ten models, several of them in more than one version. Qwen4 35B scored about level with the next best, Inkling, or better, and wrote about three times as fast. [See the comparison](wiki/choosing-a-model.md).

**4. A drafter is a massive speed-up.** This is a tiny helper model that guesses the next few words for the big one to check. Gemma 4 12B went from 37 to 70 tokens per second, and Qwen3.8 27B from 23 to 41. On Qwen4, changing to a newer drafter called DFlash2 took code from 128 to 164. A drafter slowed one model down, so [test it](wiki/settings-tried.md#drafting).

**5. Make Windows clear out its RAM first.** Programs sit on memory they aren't using. Windows can move that to the drive, but it often won't until it has to. In my test on a full PC, this freed about 4 GB without my closing anything, and the same settings went from about 60 to about 90 tokens per second. [How it works](wiki/ram-decides-speed.md#the-trick-make-windows-let-go).

**6. Don't load everything at the start.** Every new chat used to take ages to start answering its first message. My coding agent was sending 38,000 tokens or more before I had typed a word: every tool it might need, plus long instructions written for a different model. Now it searches for a tool when it needs one, and the instructions are a few lines. A new chat starts at about 3,400 tokens, and the long wait has gone. [How to do it](wiki/tool-calling.md#tool-lists-fill-the-prompt).

**7. A small router ties it together.** Mine [comes with this project](tools/router/README.md). It loads whichever model an app asks for, clears RAM first, and can restart a model that has slowed down.

**Smaller changes that also earned their place:**

- **[Faster summaries](wiki/long-chats.md#caching-the-summary):** one setting cut the pause when a long chat is summarised from about a minute to about 15 seconds.
- **[A longer memory](wiki/long-chats.md#a-bigger-context):** Qwen4 didn't forget the start of a long chat. With up to 121K tokens in its context, it recalled all ten facts I had planted, most of them at the very start, in every one of 15 tests. The cost was smaller than expected: about 1 GB of the graphics card, and no clear loss of speed on short answers. My long coding test also needed only one context compaction instead of 5 to 11. (Compaction is when the agent stops to summarise a full chat, then carries on from the summary.)
- **[Bigger bites of a long prompt](wiki/settings-tried.md#prompt-chunk-size):** one number made long prompts read 11 to 12% faster. Read the warning there first.
- **[One agent at a time](wiki/settings-tried.md#several-agents-at-once):** in Strata, serving two or three at once was slower than letting them take turns, usually by a lot.
- **[A repair to tool calling](wiki/tool-calling.md#found-tools-that-are-never-used):** Qwen4 found tools and then couldn't use them. The fault was in the server, not the model. I've sent the fix to Strata.
- **[Reading pictures on the processor](wiki/desktop-and-browser.md#jobs-that-need-eyes):** this leaves more of the graphics card for the model.
- **[Smaller screenshots](wiki/screenshot-coordinates.md):** clicks stopped landing in the wrong place.

## What I settled on

**Strata** runs the model, **Codex** does the work, and **[T3 Code](https://github.com/pingdotgg/t3code)** is the window I use it through. I also tried Claude Code in place of Codex. It scored the same with this model, but [usually took longer](wiki/engines-and-apps.md#codex-or-claude-code), so I'm staying with Codex.

Before that I tried LM Studio, llama.cpp, OpenClaw and OpenCode. LM Studio is still the easiest place to start. On 1 and 2 January 2027 I also tested two newer engines, Brilliance 2026.12.31 and Caldera 0.7.3. Brilliance read new text twice as fast, but finished my agent tests no sooner. [What I made of each](wiki/engines-and-apps.md).

## Where to go

| | What it is | Read it if |
|---|---|---|
| **[The guide](guide.md)** | Eight steps, in order. Only what you need to do | You want a big model running well |
| **[The wiki](wiki/README.md)** | Everything I learned: measurements, dead ends and faults | You want to know why, or something is going wrong |
| **[The tools](tools/README.md)** | What I built, what I changed and what I used | You want to use or check my setup |

## How far to trust this

Everything was measured on one Windows 11 PC: an AMD Radeon RX 9060 XT (16 GB), a Ryzen 7 5700X3D and 32 GB of RAM. Many results come from one or two runs, and each page says how many.

**Results go out of date quickly.** These are from 9 December 2026 to 2 January 2027, and the software changes every few days. In a month or two, some speeds, faults and even the best choice of engine may be different. Each page says which versions it used, and [this list](wiki/versions.md) puts them in one place.

Treat the numbers as what happened here, not as a promise for your PC.

**I have no NVIDIA card.** The [NVIDIA advice](wiki/nvidia.md) comes from Strata's documentation and other people's published results.

Results from other PCs are welcome as issues, above all when they disagree with mine. The [open questions](wiki/open-questions.md) are a good place to start.

This is a personal project, shared as it is, so support is limited. The code and text are under the [MIT licence](LICENSE). It isn't connected to Strata, to the makers of the models or to any other project it mentions.
