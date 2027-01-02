# Engines and apps

**For Qwen4 35B on a 16 GB card, Strata was the engine that worked best here. LM Studio was easier for smaller models.** For the app on top, Codex gave me the fewest problems. Claude Code scored the same in my tests, but usually took longer.

*Tested with: the versions given in each section, 9 December 2026 to 2 January 2027. Most of these projects release something new every week or so. Newer versions may behave differently. [All versions](versions.md).*

An engine runs the model. An app or agent is what you type into; it sends your request to the engine and carries out tool calls. All of this was on Windows 11 with an RX 9060 XT 16 GB, 9 December 2026 to 2 January 2027.

**What I use now:** Strata, Codex and [T3 Code](https://github.com/pingdotgg/t3code), which puts all my agents in one window on the PC and phone. I may still switch from Codex to Claude Code, but it was [slower in most of my tests](#codex-or-claude-code).

## Engines

### Strata

My December tests used versions 0.2.31 to 0.2.35 of the app, and the January ones 0.2.48 and 0.2.49. [Project page](https://github.com/Niko1221/Strata).

- **Good:** it splits big models between the card, RAM and SSD by how often each part is used. It ran Qwen4 at about 90 tokens/s here in December, and at about 100 with the January engine.
- **Three engine programs.** Qwen4 Compact, Qwen4 GGUF files and Inkling each have their own, with different memory settings. `--vram-reserve` and `--vram-reserve-mib` aren't the same setting. See [Graphics memory spill](graphics-memory-spill.md).
- **Speaks several formats.** Codex, Claude Code and ordinary chat apps can all connect directly.
- **Fixes I needed:** two for [tool calling](tool-calling.md), both now [sent to the project](open-questions.md#waiting-for-the-strata-project), and one to [read pictures on the processor](desktop-and-browser.md#jobs-that-need-eyes). All are branches in my fork. An update overwrites them.
- **Health check trap:** the server can answer "200 OK" after the engine has died. Look at `loaded` in the reply ([issue 9709](https://github.com/Niko1221/Strata/issues/9709)).

### LM Studio

Version 0.4.30, with its ROCm runtime 2.86.1. ROCm is AMD's software for running this kind of work on its cards.

- **Good:** the easiest place to start, and fine for models that fit.
- **Two copies in memory.** Loading on demand, plus another app asking for a preload, loaded the model twice. That left 548 MiB of RAM. I turned both off.
- **Load collisions.** When two apps asked for different models at the same moment, both loads failed. It happened three times in one night.
- **Some options are dropped without a warning,** including a [thinking limit](instructions-and-thinking.md#which-setting-is-obeyed) given at load.
- **No separate drafting models.** A [drafting model](settings-tried.md#drafting) in its own file had to run in `llama-server` instead.

### llama.cpp

My Vulkan build was b13171. The ROCm one was LM Studio's runtime 2.86.1. Both are from December 2026.

- **ROCm on Windows misread free memory.** With 15,736 MiB of the card in use, the 2.86.1 runtime reported 16,158 of 16,304 MiB free. Automatic fitting then overfilled the card and ignored the margin I set. Choose the number of layers yourself, or add what other programs use to the margin. Vulkan reported 12,936 MiB free at the same moment, which is also wrong but closer. I haven't checked newer versions.
- **Memory mapping filled my RAM.** By default, a Vulkan build kept the whole model file in RAM, even the parts already on the card. `--load-mode none` stopped that. It also put 4.4 GB in shared graphics memory.
- **Vulkan or ROCm?** It depends on the model. Vulkan was half as fast with Qwen3.8 27B (about 12 against 23 tokens/s). It was slightly faster with Gemma 4 26B QAT (31 against 29, on 12 matching questions).

### Brilliance and Caldera

Two newer engines with code written for AMD's RDNA 4 cards. I tested both against Strata overnight on 1 and 2 January 2027, on a quiet PC.

**Versions:** Brilliance 2026.12.31, Caldera 0.7.3, and Strata 0.2.49 with engine 0.1.101. The agent tests ran in Codex 0.180.0. All three engines are moving fast, so check for newer results before you choose between them.

**Brilliance reads new text about twice as fast as Strata, but finished the agent tests no sooner. Caldera was slower than both. Strata is still my default.**

| Qwen4 35B, 128K context | Strata | Brilliance | Caldera |
|---|---|---|---|
| Reading about 18,900 tokens, tokens/s | 2,190 | **4,390** | 1,680 |
| Wait before answering 80,000 tokens | 36 s | **17 s** | 64 s |
| Writing prose, tokens/s | 104 | 109 | 77 |
| Writing code, tokens/s | **166** | 156 | 108 |
| Recall, tool call and picture checks | all right | all right | all right |
| `long-project`, two runs | 38/39 and 38/39 | 38/39 and 38/39 | not run |
| Time for each run | 8.7 and 8.7 min | 10.5 and 7.9 min | |
| `long-assistant`, one run | 33/33, 1.7 min | 33/33, 2.4 min | not run |
| Model version | IQ3_S | IQ4R-V4, 40 GiB file | STQ 3.0-bit, 27 GiB file |

Speeds are averages: two loads for Brilliance, one each for Strata and Caldera. The 80,000-token wait is a single run. Each answer is in [engine-test.csv](data/engine-test.csv). The scored tests are described in [agent tests](../tools/agent-tests/README.md). I first gave both office runs 32, because of [a fault in my marking](testing-models.md#the-test-was-wrong).

Why doesn't the faster reading show up? My best guess is that an agent mostly adds a little to a chat the engine already holds, so there isn't much new text to read. It should help more when you open a long chat cold or paste in something big. I didn't time those with an agent.

**Strata has gained a little since.** These runs used 4,096-token chunks. With [8,192](settings-tried.md#prompt-chunk-size) it reads long prompts 11 to 12% faster, which still leaves Brilliance well ahead.

Brilliance's lead doesn't seem to come from a setting I could copy. It reads only 2,048 tokens at a time. When I timed Strata on one prompt of about 20,700 tokens, 40% of the time went on multiplying by the experts' weights, and no other step took more than about 10%. An AI compared the two programs' code for me. It found that Brilliance has more routines written by hand for this kind of card, and keeps more of its numbers in a smaller format the card handles faster. I haven't tested how much each of those adds.

**[Brilliance](https://github.com/adamczhang/Brilliance), version 2026.12.31**

- **Codex can't use it directly.** It refused every request, because it doesn't accept the "custom" format Codex uses for `apply_patch`. I put a small translator between them for these tests. It also left out two other kinds of tool entry, `namespace` and `tool_search`, so finding tools during a chat is untested.
- **It wants an SSD with space.** Its 19 GiB lookup table was copied to the NVMe drive. The rest of the model was on a hard drive, so loading took 4 to 8 minutes.
- **Running several agents at once [gained nothing](settings-tried.md#the-same-test-in-brilliance),** though it didn't slow down as Strata did.
- **Memory is tight.** The first start ran out of RAM just after making that copy. The second worked. It also warned that none of the graphics memory I asked it to leave free was left.

**[Caldera](https://github.com/yassinsolim/caldera), version 0.7.3**

- **I had to build it from source** with AMD's development tools.
- **Don't run its lookup table from a hard drive.** It wrote at 10 tokens/s. I changed one line so that it read the table from a copy on the NVMe drive, and that is the version in the table above.
- **Locking the table in RAM didn't help here.** With about 18 GiB of RAM free, it ran out while loading. With 22 GiB it loaded and wrote at 79 tokens/s, but read the long prompt at only about 170. I think RAM was nearly full, but I didn't confirm that.

## Apps and agents

### Codex

Versions 0.177.3 to 0.180.0. Most of my results come from 0.177.4. The tests from 2 January 2027 used 0.180.0.

- About 3,400 tokens of fixed prompt once cloud apps are off, the smallest I measured.
- On Windows, set `windows.sandbox="unelevated"` if [every command is blocked](windows-troubleshooting.md).
- A 24K context was too small. A real session ran out straight away.
- When you attach a picture on the command line, put the prompt before `-i`. Otherwise Codex waits for typed input.

### Claude Code

Version 2.1.356, set up on 26 December.

- It connects to Strata through `/v1/messages`.
- Its fixed prompt was 10,500 to 12,000 tokens.
- In a short check it read and wrote files, searched, used the browser and wrote at mostly 80 to 130 tokens/s.
- Its built-in web search needs Anthropic's servers. Use a search MCP server instead.
- It has no sandbox on Windows.
- **Its own summaries worked.** Four chats filled up, at 101,000 to 113,000 tokens. Each was cut to between 7,600 and 16,300 in 25 to 77 seconds, and the job still got full marks.
- My desktop clicks ran with every click approved in advance. Left on "ask", I'd expect the same [clash with the mouse](desktop-and-browser.md#approving-each-click-doesnt-work-on-the-same-pc) as in Codex.

### Codex or Claude Code?

**With Qwen4 on my PC, both got the same marks. Codex was quicker in five of the six jobs, and about twice as fast at long coding.** I ran them on 2 January 2027 with Codex 0.180.0, Claude Code 2.1.356, Strata 0.2.49 with engine 0.1.101, and DFlash2. Each time is one run.

| Job | Score, both | Codex, minutes | Claude Code, minutes |
|---|---|---|---|
| Long coding | 38 of 39 | **8.7, 8.4** | 18.7, 19.4 |
| Long research | 25.5 of 25.5 | **2.2** | 7.1, 4.1 |
| Long office task | 33 of 33 | **2.3** | 4.0 |
| Desktop | 8.5 of 8.5 | **7.2** | 9.2, 10.3 |
| Jobs that need eyes | 4.5 of 4.5 | **2.3** | 3.0 |
| Browser | 12 of 12.5 | 2.1 | **1.4** |

**The model wasn't slower. It wrote more.** It ran at about 125 tokens/s in both. In the coding job it wrote about 48,000 tokens in Codex and 109,000 to 116,000 in Claude Code, and most of the extra was thinking.

| | Codex | Claude Code |
|---|---|---|
| Start of every chat | 3,500 to 4,100 tokens | 10,500 to 11,000 |
| Commands on Windows | Kept in a sandbox | No sandbox; it asks first |
| Skills | I turned the list off for the local model | Found and followed a test skill |
| Long chats | Filled up more slowly | Filled up sooner, and its own summaries worked |

**Part of the difference was the instructions.** In Codex, my short instructions replace the built-in ones. In Claude Code they were only added after its own. So I ran three jobs again with Claude Code's own replaced too, using `--system-prompt-file`. The scores stayed the same.

| Job | Codex, minutes | Claude Code, minutes | Claude Code, instructions replaced |
|---|---|---|---|
| Long research | 2.2 | 7.1, 4.1 | 3.2, 2.9 |
| Long office task | 2.3 | 4.0 | 2.3 |
| Long coding | **8.7, 8.4** | 18.7, 19.4 | 15.0, and one spoiled time |

In the two shorter jobs it then wrote about as much as in Codex. In the coding job it still wrote 84,000 and 134,000 tokens, against about 48,000. I don't know why. The second coding run's time doesn't count, because graphics memory overflowed into ordinary RAM and slowed the model for 35 minutes.

**I'm staying with Codex for the local model.** At its best, Claude Code matched it on the shorter jobs, and it stayed slower at long coding. Claude Code still makes sense if you want its skills and commands or already know it. If you use it, replace its instructions.

- **"Medium" thinking does nothing for Qwen4 in Strata.** Strata turns it into "high". I found this in its code after asking Claude Code for medium in some runs, so every run here really used high. Choose low if you want less thinking. I didn't test that.
- Claude Code also lists its built-in skills in every chat. Turning off seven I didn't need, with `skillOverrides` in its settings, cut that list from about 6,200 characters to under 2,000. I didn't measure what that does to speed.
- The desktop gap is smaller than it looks. Settings was already open in the Codex run, which saved about a minute.
- Claude Code's browser win is one run each, so it could be chance.

Every run is in [codex-or-claude-code.csv](data/codex-or-claude-code.csv).

### OpenCode

Version 1.19.6.

- With Inkling, it finished four coding jobs in 93 to 178 seconds each: three fully right, one partly. OpenClaw had run out of time on two of them.
- Sub-agents [had no tools](tool-calling.md#sub-agents-with-no-tools-in-opencode) under one permission mode.
- `opencode run` waits for typed input when a script starts it. Close its input.
- It also loads skills from Claude Code's folder. Set `OPENCODE_DISABLE_CLAUDE_CODE=1` to stop that.

### OpenClaw

Versions 2026.11 and 2026.12.

- It is an assistant that stays running, rather than a coding agent.
- Its default setup cost quality with a local model. Inkling scored 18 and 17 of 20 when asked directly, and 14 through OpenClaw. With simpler, direct tools it scored 17.
- It started with about 33,000 tokens of prompt.
- It cut my instruction files at 4,000 characters without saying so. Rules at the end were never seen. The settings are `bootstrapMaxChars` and `bootstrapTotalMaxChars`.
- A five-minute limit per turn stopped long coding jobs.

### The same model in three agents

Inkling in LM Studio 0.4.30, 24K context, three small coding jobs, one run each, 12 December 2026. Codex was 0.177.3 and OpenCode 1.19.6. I didn't record Claude Code's version. Each job had two or three groups of hidden checks.

| Agent | Groups passed | Seconds |
|---|---|---|
| Codex | 7 of 8 | 277, 282, 153 |
| Claude Code | 7 of 8 | 395, 359, 113 |
| OpenCode | 5 of 8 | 178, 420 (ran out of time), 128 |

That is too little to rank them. It does show that the agent changes the result, so test the pair you plan to use.

## What to do

1. Start with LM Studio and a model that fits on the card.
2. Move to Strata when you want a 35B model.
3. Run one engine at a time, and one model at a time.
4. After any update, repeat a short speed test and one tool call.

## What this doesn't show

- All of these projects change weekly. Check the version before you rely on a fault being there.
- The three engines each used their own compressed version of Qwen4, with their own default settings. So this compares whole setups, not engines alone.
- I didn't test Linux, or NVIDIA cards. [NVIDIA cards](nvidia.md) collects what others found.
