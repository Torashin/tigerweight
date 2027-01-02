# What was tested with what

**These results are snapshots. Local AI software changes every few days, so a speed or a fault on these pages may be out of date within a month or two.** Strata released six versions between 25 December 2026 and 1 January 2027. One engine update alone made Qwen4 [read long prompts more than 50% faster](settings-tried.md#dflash2-or-mtp-for-qwen4).

Check the date and version beside a result before you rely on it. This page lists them all in one place.

## How long each kind of result is likely to last

This is my judgement, not something I measured.

| Kind of result | How well it should keep |
|---|---|
| Exact speeds, and which engine is fastest | Badly. Measure again after an update |
| Faults and the ways round them | Badly. Check whether a newer version has fixed it |
| Names of settings and buttons | Fairly well, but they do move |
| Which model is best | Until the next good model comes out |
| Free some RAM first, don't overfill the card, keep the prompt short, change one thing at a time | Well. They come from how the hardware works |

## What I have now

On 2 January 2027: Strata 0.2.49 with engine 0.1.101, Codex 0.180.0, Claude Code 2.1.356, T3 Code 0.1.18, ComfyUI 0.50.0, Windows-MCP 0.9.1 with two later fixes, Windows 11 build 26300 and AMD driver 32.0.32031.5009.

**Strata has two version numbers.** The app has one, such as 0.2.49. The engine inside it, which does the work, has another, such as 0.1.101. An app update doesn't always change the engine, so note both. Qwen4 and Inkling also use different engines.

## The tests

Newest first. All were on Windows 11 with an RX 9060 XT 16 GB, except the last row.

| Date | Test | Software |
|---|---|---|
| 2 January 2027 | [Desktop runs 8 and 9](desktop-and-browser.md#desktop), [browser jobs](desktop-and-browser.md#browser) and [jobs that need eyes](desktop-and-browser.md#jobs-that-need-eyes), and [long research](settings-tried.md#dflash2-or-mtp-for-qwen4), all repeated | Strata 0.2.49, engine 0.1.101, DFlash2, 8,192 chunks; Codex 0.180.0; Windows-MCP 0.9.1 with two later fixes; Playwright MCP 0.0.87 |
| 2 January | [Codex or Claude Code](engines-and-apps.md#codex-or-claude-code) | Strata 0.2.49, engine 0.1.101, DFlash2, 8,192 chunks; Codex 0.180.0; Claude Code 2.1.356; Windows-MCP 0.9.1 with two later fixes; Playwright MCP 0.0.87 |
| 2 January | [Prompt chunks](settings-tried.md#prompt-chunk-size) and [several agents at once](settings-tried.md#several-agents-at-once) | Strata 0.2.49, engine 0.1.101, DFlash2 |
| 2 January | [Several agents at once in Brilliance](settings-tried.md#the-same-test-in-brilliance) | Brilliance 2026.12.31, DFlash2 |
| 1 to 2 January | [Brilliance and Caldera against Strata](engines-and-apps.md#brilliance-and-caldera) | Brilliance 2026.12.31; Caldera 0.7.3; Strata 0.2.49, engine 0.1.101, DFlash2; agent tests in Codex 0.180.0 |
| 1 January | [DFlash2 against MTP](settings-tried.md#dflash2-or-mtp-for-qwen4) | Strata 0.2.49, engines 0.1.85 and 0.1.101 |
| 1 January | [Found tools, one browser job](tool-calling.md#found-tools-that-are-never-used) | Strata 0.2.49, engine 0.1.101, MTP. Codex version not recorded |
| 1 January | [RAM script on a full PC](ram-decides-speed.md#does-the-script-help-on-a-full-pc) | Strata 0.2.48, engine 0.1.85, MTP |
| 1 January | [Making pictures](making-pictures.md) | ComfyUI 0.50.0 |
| 26 December 2026 | [SlopCodeBench](choosing-a-model.md#compared-with-a-small-cloud-model) | Claude Code 2.1.356; Strata engine 0.1.85. The Codex version wasn't recorded |
| 21 December | [Desktop runs 6 and 7](desktop-and-browser.md#desktop), [clicks that miss](screenshot-coordinates.md) | Strata 0.2.35, engine 0.1.85; Codex 0.177.4; Windows-MCP 0.9.1 |
| 20 December | [Desktop runs 1 to 5](desktop-and-browser.md#desktop) | Strata 0.2.34 for run 1, then 0.2.35; Codex 0.177.4; Windows-MCP 0.9.1 |
| 20 December | [RAM decides the speed](ram-decides-speed.md#the-test) | Strata 0.2.35, engine 0.1.85, MTP |
| 16 to 18 December | [The four main builds](choosing-a-model.md#the-four-main-builds), [custom instructions](instructions-and-thinking.md#custom-instructions), [a bigger context](long-chats.md#a-bigger-context), [thread and headroom settings](settings-tried.md#ram-the-engine-leaves-free) | Strata 0.2.31, engine 0.1.79 for Qwen4 and 0.1.73 for Inkling; Codex 0.177.4 |
| 14 to 17 December | [Graphics memory spill](graphics-memory-spill.md), [slow turns and summaries](long-chats.md#what-made-turns-slow), first [tool-calling fix](tool-calling.md#found-tools-that-are-never-used) | Strata 0.2.31, engine 0.1.79 for Qwen4 and 0.1.73 for Inkling; Codex 0.177.4 |
| 9 to 13 December | [LM Studio and llama.cpp builds](choosing-a-model.md#lm-studio-and-llamacpp-builds), [thinking limits](instructions-and-thinking.md#thinking-limits), [drafting on smaller models](settings-tried.md#drafting), [the same model in three agents](engines-and-apps.md#the-same-model-in-three-agents) | LM Studio 0.4.30 with ROCm runtime 2.86.1; llama.cpp b13171 for Vulkan; Codex 0.177.3; OpenCode 1.19.6; OpenClaw 2026.11 and 2026.12. Claude Code's version wasn't recorded |
| 31 December to 1 January | [jkind9's tests on an RTX 5070 Ti](t3-qwen4.md) | Strata 0.2.48; Basalt 0.12.0 and revision 7cf66b3; Codex 0.171.0; driver 610.88 |

**The graphics driver** was 32.0.32031.5009 from 18 December on. It was updated between 17 and 18 December, and I didn't record the version before that. [Prompt reading got faster at the same time](open-questions.md#things-i-cant-explain), so be careful when comparing speeds across that date.

**Where a version wasn't recorded, I say so.** For the December Strata tests, the engine version comes from the test logs or my notes at the time. The app version comes from my notes on what was installed.

## Before you rely on a result

1. Compare its version with yours. In Strata, check both the app and the engine.
2. If yours is newer, look at the project's release notes for the setting or fault.
3. Repeat the short version of the test on your own PC. The [load test](../tools/load-test/README.md) and [agent tests](../tools/agent-tests/README.md) are there for that.

If you send a result, please give the date, the app and engine versions, your graphics driver and the exact model file. Without them nobody can tell later whether it still holds.
