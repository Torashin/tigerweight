# Engines and apps

**For Qwen4 35B on a 16 GB card, Strata was the engine that worked best here. LM Studio was easier for smaller models.** For the app on top, Codex gave me the fewest problems. Claude Code now works too, with less testing.

An engine runs the model. An app or agent is what you type into; it sends your request to the engine and carries out tool calls. All of this was on Windows 11 with an RX 9060 XT 16 GB, 9 to 26 December 2026.

**What I use now:** Strata, Codex and [T3 Code](https://github.com/pingdotgg/t3code), which puts all my agents in one window on the PC and phone. I may switch from Codex to Claude Code.

## Engines

### Strata

My tests used versions 0.2.31 to 0.2.35 of the app. [Project page](https://github.com/Niko1221/Strata).

- **Good:** it splits big models between the card, RAM and SSD by how often each part is used. It ran Qwen4 at about 90 tokens/s here.
- **Three engine programs.** Qwen4 Compact, Qwen4 GGUF files and Inkling each have their own, with different memory settings. `--vram-reserve` and `--vram-reserve-mib` aren't the same setting. See [Graphics memory spill](graphics-memory-spill.md).
- **Speaks several formats.** Codex, Claude Code and ordinary chat apps can all connect directly.
- **Fixes I needed:** two for [tool calling](tool-calling.md) and one to [read pictures on the processor](desktop-and-browser.md#jobs-that-need-eyes). All are branches in my fork. An update overwrites them.
- **Health check trap:** the server can answer "200 OK" after the engine has died. Look at `loaded` in the reply ([issue 9709](https://github.com/Niko1221/Strata/issues/9709)).

### LM Studio

Version 0.4.30, with its ROCm runtime 2.86.1. ROCm is AMD's software for running this kind of work on its cards.

- **Good:** the easiest place to start, and fine for models that fit.
- **Two copies in memory.** Loading on demand, plus another app asking for a preload, loaded the model twice. That left 548 MiB of RAM. I turned both off.
- **Load collisions.** When two apps asked for different models at the same moment, both loads failed. It happened three times in one night.
- **Some options are dropped without a warning,** including a [thinking limit](instructions-and-thinking.md#which-setting-is-obeyed) given at load.
- **No separate drafting models.** A [drafting model](settings-tried.md#drafting) in its own file had to run in `llama-server` instead.

### llama.cpp

- **ROCm on Windows misread free memory.** With 15,736 MiB of the card in use, the 2.86.1 runtime reported 16,158 of 16,304 MiB free. Automatic fitting then overfilled the card and ignored the margin I set. Choose the number of layers yourself, or add what other programs use to the margin. Vulkan reported 12,936 MiB free at the same moment, which is also wrong but closer. I haven't checked newer versions.
- **Memory mapping filled my RAM.** By default, a Vulkan build kept the whole model file in RAM, even the parts already on the card. `--load-mode none` stopped that. It also put 4.4 GB in shared graphics memory.
- **Vulkan or ROCm?** It depends on the model. Vulkan was half as fast with Qwen3.8 27B (about 12 against 23 tokens/s). It was slightly faster with Gemma 4 26B QAT (31 against 29, on 12 matching questions).

## Apps and agents

### Codex

Version 0.177.4. Most of my results come from it.

- About 3,400 tokens of fixed prompt once cloud apps are off, the smallest I measured.
- On Windows, set `windows.sandbox="unelevated"` if [every command is blocked](windows-troubleshooting.md).
- A 24K context was too small. A real session ran out straight away.
- When you attach a picture on the command line, put the prompt before `-i`. Otherwise Codex waits for typed input.

### Claude Code

Version 2.1.356, set up on 26 December.

- It connects to Strata through `/v1/messages`.
- Its fixed prompt was about 12,000 tokens.
- In a short check it read and wrote files, searched, used the browser and wrote at mostly 80 to 130 tokens/s.
- Its built-in web search needs Anthropic's servers. Use a search MCP server instead.
- It has no sandbox on Windows.
- I haven't tested a chat long enough to need a summary, desktop clicking, or my scored tests.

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

Inkling in LM Studio, 24K context, three small coding jobs, one run each, 12 December. Each job had two or three groups of hidden checks.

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
- I didn't test Linux, or NVIDIA cards. [NVIDIA cards](nvidia.md) collects what others found.
