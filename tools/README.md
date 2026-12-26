# The tools

Three kinds: small tools that live in this folder, other people's projects that I changed, and projects I used as they are.

You don't need any of them to follow [the guide](../guide.md).

## In this folder

These are my own and have no repo of their own. They need [Node.js](https://nodejs.org). I use version 26. Except where a page says so, there is nothing else to install.

| Tool | What it does | How far it was tested |
|---|---|---|
| [Router](router/README.md) | Loads the right Strata model when an app asks for it, and can free RAM first | The version I use daily. This copy, with its settings moved into a file, was tested with a stand-in engine only |
| [Load test](load-test/README.md) | Loads a model with one setting changed, and records its speed and memory | Rewritten from the script behind the [RAM result](../wiki/ram-decides-speed.md). This version was tested with a stand-in engine only |
| [Agent tests](agent-tests/README.md) | Gives a model long, realistic jobs through Codex or Claude Code, and marks them | The scripts behind most scores in the wiki, with file locations changed |
| [Claude Code on a local model](claude-code-local/README.md) | Settings that run Claude Code on your own model, apart from your normal setup | A shorter version of the setup I use. This version was tested with a stand-in server only |

To check them, run `npm test` in the main folder. It needs no model or graphics card. One of the tests uses Codex, so install that first.

## My forks

A fork is a copy of someone else's project with changes. The original authors did most of the work here, so please look at theirs first.

| Fork | Original | What I changed | Why it's here |
|---|---|---|---|
| [Strata](https://github.com/Torashin/Strata/branches) | [Niko1221/Strata](https://github.com/Niko1221/Strata) | Four small fixes, listed below | It runs the models |
| [Task-record harness](https://github.com/Torashin/TaskSystemAudabilityHarness) | [jkind9/TaskSystemAudabilityHarness](https://github.com/jkind9/TaskSystemAudabilityHarness) | Working rules, thinking levels and choice of model for each job | I used it to keep records while I worked with Claude Code and Codex |
| [VISOR](https://github.com/Torashin/VISOR) | [SirjohnQC/VISOR](https://github.com/SirjohnQC/VISOR) | Person detection, and more reliable waking and brightness | It darkens the screen when I walk away. It also [blacked out the model's screenshots](../wiki/desktop-and-browser.md#traps), so close it before desktop jobs |

Strata and VISOR are under the MIT licence. The task-record harness has no licence, because the original has none. You can read it on GitHub, but ask its authors before you reuse it.

### The Strata fixes

Each fix is a separate branch. The main branch of my fork has none of them.

| Branch | What it fixes | State |
|---|---|---|
| [`fix/qwen4-found-tools-in-tool-list`](https://github.com/Torashin/Strata/tree/fix/qwen4-found-tools-in-tool-list) | Qwen4 [couldn't call tools it had just found](../wiki/tool-calling.md#found-tools-that-are-never-used). Includes the next fix too | Worked in my tests, until a Strata update replaced it. From reading the code, 0.2.44 doesn't have it |
| [`fix/qwen4-tool-markup-retry`](https://github.com/Torashin/Strata/tree/fix/qwen4-tool-markup-retry) | Retries a tool request that arrives as plain text. Builds on [pull request 9089](https://github.com/Niko1221/Strata/pull/9089) by another contributor | Its tests pass, but I never saw it rescue a real one. Strata 0.2.44 has its own version |
| [`fix/qwen4-cpu-vision`](https://github.com/Torashin/Strata/tree/fix/qwen4-cpu-vision) | Lets Qwen4 read pictures on the processor, which saves graphics memory | Worked in my tests. Newer Strata versions have their own |
| [`fix/hip-kv-init-cells`](https://github.com/Torashin/Strata/tree/fix/hip-kv-init-cells) | Passes on a setting that may avoid a [driver reset](../wiki/windows-troubleshooting.md#the-driver-reset-an-explanation-i-havent-tested). This is [pull request 9147](https://github.com/Niko1221/Strata/pull/9147) by MarrasFederico, unchanged | Never run with a model. Only for versions before 0.2.34 |

These branches are based on Strata 0.2.31, so they are well behind the current version. There is no easy way to install them: they are source code, for people who already build or patch Strata. I haven't sent them to the Strata project.

## Used as they are

| Project | What I used it for |
|---|---|
| [LM Studio](https://lmstudio.ai) and [llama.cpp](https://github.com/ggml-org/llama.cpp) | Running smaller models |
| [Codex](https://github.com/openai/codex) and [Claude Code](https://claude.com/claude-code) | Coding agents |
| [T3 Code](https://github.com/pingdotgg/t3code) | One window for all the agents, on the PC and phone |
| [Windows-MCP](https://github.com/CursorTouch/Windows-MCP) | Desktop control |
| [Playwright MCP](https://github.com/microsoft/playwright-mcp) | Browser control |
| [SlopCodeBench](https://github.com/SprocketLab/slop-code-bench) | A coding test in which the requirements keep changing |
