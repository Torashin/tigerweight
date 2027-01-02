# The tools

Three kinds: small tools that live in this folder, other people's projects that I changed, and projects I used as they are.

You don't need any of them to follow [the guide](../guide.md).

## In this folder

These are my own and have no repo of their own. They need [Node.js](https://nodejs.org). I use version 26. Except where a page says so, there is nothing else to install.

| Tool | What it does | How far it was tested |
|---|---|---|
| [Router](router/README.md) | Loads the right Strata model when an app asks for it, and can free RAM first. On NVIDIA it can also be set up to run [one Basalt model](router/README.md#basalt-on-windows) in place of Strata | I use the Strata version daily. This copy, with its settings moved into a file, was tested with a stand-in engine only. jkind9 ran the Basalt part on [an RTX 5070 Ti](../wiki/t3-qwen4.md#checks-on-the-rtx-5070-ti) |
| [Load test](load-test/README.md) | Loads a model with one setting changed, and records its speed and memory | Rewritten from the script behind the [RAM result](../wiki/ram-decides-speed.md). This version was tested with a stand-in engine only |
| [Agent tests](agent-tests/README.md) | Gives a model long, realistic jobs through Codex or Claude Code, and marks them | The scripts behind most scores in the wiki, with file locations changed |
| [Claude Code on a local model](claude-code-local/README.md) | Settings that run Claude Code on your own model, apart from your normal setup | A shorter version of the setup I use. This version was tested with a stand-in server only |
| [Quicker Qwen-Image edits](qwen-image-edit/README.md) | A ComfyUI add-on that lets Qwen-Image 2.1 Turbo edit pictures on my AMD card | I use it, and tested it with a handful of edits. It needs ComfyUI, not Node.js |

To check them, run `npm test` in the main folder. It needs no model or graphics card. One of the tests uses Codex, so install that first.

## My forks

A fork is a copy of someone else's project with changes. The original authors did most of the work here, so please look at theirs first.

| Fork | Original | What I changed | Why it's here |
|---|---|---|---|
| [Strata](https://github.com/Torashin/Strata/tree/integrate/upstream-v0.2.49) | [Niko1221/Strata](https://github.com/Niko1221/Strata) | Two small fixes for Qwen4, listed below | It runs the models |
| [Task-record harness](https://github.com/Torashin/TaskSystemAudabilityHarness) | [jkind9/TaskSystemAudabilityHarness](https://github.com/jkind9/TaskSystemAudabilityHarness) | Working rules, thinking levels and choice of model for each job | I used it to keep records while I worked with Claude Code and Codex |
| [VISOR](https://github.com/Torashin/VISOR) | [SirjohnQC/VISOR](https://github.com/SirjohnQC/VISOR) | Person detection, and more reliable waking and brightness | It darkens the screen when I walk away. It also [blacked out the model's screenshots](../wiki/desktop-and-browser.md#traps), so close it before desktop jobs |

Strata and VISOR are under the MIT licence. The task-record harness has no licence, because the original has none. You can read it on GitHub, but ask its authors before you reuse it.

### The Strata fixes

Both fixes are on [one branch](https://github.com/Torashin/Strata/tree/integrate/upstream-v0.2.49), on top of Strata 0.2.49. The main branch of my fork has neither.

| Fix | What it does | State |
|---|---|---|
| [Found tools](https://github.com/Torashin/Strata/commit/467a9d6a9d02f5ebb30a22d6f4d50965154a6056) | Lets Qwen4 [call tools it has just found](../wiki/tool-calling.md#found-tools-that-are-never-used) | Strata 0.2.49 still needs it. With it, one browser job worked 4 times out of 4. Without it, it worked once in 4. Sent to Strata as [pull request 13329](https://github.com/Niko1221/Strata/pull/13329) |
| [Retry text](https://github.com/Torashin/Strata/commit/ce66ac67c42c00e8f4eba2c093e96f557292dd75) | Corrects the opening text when Strata [retries a tool request that arrived as plain text](../wiki/tool-calling.md#tool-requests-that-arrive-as-plain-text) | Its tests pass, but I never saw it rescue a real one. Sent as [pull request 13330](https://github.com/Niko1221/Strata/pull/13330) |

There is no easy way to install them: they are source code, for people who already build or patch Strata. I sent both to the Strata project on 2 January 2027. If they are accepted, a later version will include them.

## Used as they are

| Project | What I used it for |
|---|---|
| [LM Studio](https://lmstudio.ai) and [llama.cpp](https://github.com/ggml-org/llama.cpp) | Running smaller models |
| [Codex](https://github.com/openai/codex) and [Claude Code](https://claude.com/claude-code) | Coding agents |
| [T3 Code](https://github.com/pingdotgg/t3code) | One window for all the agents, on the PC and phone |
| [Windows-MCP](https://github.com/CursorTouch/Windows-MCP) | Desktop control |
| [Playwright MCP](https://github.com/microsoft/playwright-mcp) | Browser control |
| [SlopCodeBench](https://github.com/SprocketLab/slop-code-bench) | A coding test in which the requirements keep changing |
