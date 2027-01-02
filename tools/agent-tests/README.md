# Agent tests

Gives a model long, realistic jobs through a real coding agent, then marks the result automatically. [Testing models](../../wiki/testing-models.md) explains why I built it and what it got wrong along the way.

## The tests

| Name | Turns | What happens |
|---|---|---|
| `long-project` | 16 | Builds a small program while the requirements change |
| `long-research` | 15 | Plans a trip from local web pages as new limits are added |
| `long-assistant` | 16 | Drafts and corrects two documents, with facts that change |
| `browser-tasks` | 6 | Tables, forms, a login and links on a local test site |
| `shell-files` | 8 | Small jobs with files and commands |
| `desktop-tasks` | 5 | Notepad, Calculator, File Explorer and Settings on the real desktop |
| `browser-visual` | 3 | Shapes, a chart and a clock that can be read only by looking |

In the long tests, the agent sometimes has to summarise the chat to make room. After each summary, the test asks the model what the goal is and what is left, and marks the answer.

My written question sets aren't included. If they were public, future models could be trained on them.

## Run one

You need [Codex](https://github.com/openai/codex), already set up to use your local model. In the main folder:

```
node tools/agent-tests/run.mjs --model my-coding-model --scenario long-project --provider strata
```

- `--model` is the model name you use in Codex.
- `--provider` is the name of the `model_providers` entry in your Codex settings.
- `--codex-home` points to another Codex settings folder, if you keep one for local models.
- `--dry-run` shows the command without running anything.
- `--help` lists the rest.

Results go into `tools/agent-tests/results`. To compare them:

```
node tools/agent-tests/compare.mjs tools/agent-tests/results > table.md
```

To run the same test on Claude Code with a cloud model, add `--driver claude --model haiku`. That uses your Claude account and counts towards its limits.

To run it on Claude Code with a local model, point to a settings folder for that model, such as the one from [Claude Code on a local model](../claude-code-local/README.md):

```
node tools/agent-tests/run.mjs --driver claude --claude-home C:\path\to\settings --model my-coding-model --scenario long-project
```

It stops if the folder's `ANTHROPIC_BASE_URL` isn't on this PC, so nothing goes to the cloud by mistake. This way keeps Claude Code's permission rules, and nobody is there to answer a question, so anything set to "ask" is refused. Use a copy of the folder for testing:

- For the file, research and coding tests, set `defaultMode` to `acceptEdits` and add `Bash` and `PowerShell` to `allow`.
- For the desktop tests, move the click and typing tools from `ask` to `allow`, and leave the shell out.

Add `--instructions file.md` to give the agent your own instructions. Claude Code adds them after its own. With `--claude-home`, add `--replace-instructions` as well to use yours instead, as Codex does.

> **These tests let the agent run commands without asking.** Codex limits shell commands to a temporary folder, but not what is done through MCP tools. Claude Code has no such limit on Windows. With a cloud model these tests also skip its permission checks, and with a local one they allow whatever your settings folder allows. So use it only on a PC or virtual machine you can afford to have changed. `desktop-tasks` and `browser-visual` take over the mouse and keyboard, so save your work and leave the PC alone until they finish. Windows-MCP also includes PowerShell, registry and file tools. Before a desktop test, [limit it to the tools it needs](../../wiki/desktop-and-browser.md#desktop).

## Good to know

- The long tests take from 6 minutes to over an hour each.
- The browser tests expect a Playwright MCP server named `playwright-browser`. `long-research` also uses one named `web-fetch`. The desktop tests expect one named `windows-mcp`.
- The desktop tests also need `--override 'mcp_servers.windows-mcp.default_tools_approval_mode="approve"'`, so that clicks don't wait for approval. That approves every tool you left enabled.
- They were written for Codex 0.177.4. All but `shell-files` also ran on 0.180.0 without changes. A newer version may need some.
- `long-project` has one check that the job never asks for, at least four test files. No run has passed it, so 38 of 39 is really full marks.
- Scores from before 2 January 2027 used an older marker, which could take up to two points off `long-assistant` by mistake. `rescore.mjs` marks saved results again. It changes the files, so give it copies.
- Run your starting setup twice before you compare anything.

`examples/state-file` holds an experiment that made the model keep notes for itself. [It didn't help.](../../wiki/long-chats.md#what-didnt-work)
