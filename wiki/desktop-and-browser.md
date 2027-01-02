# Desktop and browser control

**Qwen4 can control a real Windows desktop and a browser, and it passed every check in five of seven desktop runs.** The big speed gain came from fixing memory, not from clever prompting. It controls your actual PC, so read the safety section first.

*Tested with: Strata 0.2.31 to 0.2.35, Codex 0.177.4 and Windows-MCP 0.9.1, 18 to 21 December 2026. Newer versions may behave differently. [All versions](versions.md).*

## Safety first

- **The model has your mouse and keyboard.** It can click anything you could click. Close anything private and stay near the PC.
- **A sandbox doesn't cover the desktop.** Codex can limit what shell commands do. That limit doesn't apply to anything done through a desktop tool. Windows-MCP also includes PowerShell, registry, process and file tools, and those aren't limited either.
- **Claude Code has no sandbox on Windows.** It asks before a command, unless you have given it full access.
- **Use a separate browser profile** that isn't signed in to anything. A web page can contain text written to trick the model.
- **Leave out tools you don't need.** For Windows-MCP, I list the allowed ones in Codex's `config.toml` (below). I keep file upload and "run any code" switched off in the browser server.
- **Tell the model to stop if you take over.** My instructions say to stop and ask when the tool reports that control was interrupted.
- **Check that approval prompts reach you.** One of my jobs needed 13 clicks, so it would ask 13 times. I haven't confirmed that the prompts show properly in my chat app.

## Desktop

To install the server, follow [its own instructions](https://github.com/CursorTouch/Windows-MCP). Then add an allowed list to its section in Codex's `config.toml`. This one leaves out the PowerShell, registry, process and file tools:

```toml
enabled_tools = ["Snapshot", "Screenshot", "Click", "Type", "Scroll", "Move", "Shortcut", "Wait", "WaitFor", "App", "Clipboard", "MultiSelect", "MultiEdit", "ControlStatus", "DisplayInventory"]
default_tools_approval_mode = "prompt"
```

It is still not a full barrier. A model that can click and type can open a terminal like you can.

I used Windows-MCP 0.9.1 with Codex 0.177.4 and Qwen4 IQ3_S. The test has five jobs worth 8.5 points: save a file in Notepad, do a sum in Calculator, rename a file, copy text between two documents, and read a value from Settings. The shell couldn't write to the test folder, so the file jobs needed the desktop tools.

| Run | Score | Minutes | What changed |
|---|---|---|---|
| 1 | 3.5 | 12.4 | Found tools couldn't be called ([why](tool-calling.md)) |
| 2 | 8.5 | 20.6 | That fault fixed |
| 3 | 5.5 | 37.7 | Notepad reopened old tabs left by run 2 |
| 4 | 8.5 | 27.5 | Test cleaned up after itself |
| 5 | 8.5 | 31.9 | Shorter screen text, and advice to do several actions in a row |
| 6 | 8.5 | **8.4** | More free RAM and graphics memory |
| 7 | 8.5 | 8.0 | Limit on thinking after each desktop action |

Runs 1 to 5 were on 20 December 2026, and runs 6 and 7 the day after.

### What helped

**Free memory at load.** Writing speed went from about 20 tokens/s to about 90. The engine keeps the busiest parts of the model, called experts, on the graphics card. In the slow runs other programs held several gigabytes of it, and RAM was short too.

| Experts on the card | Writing speed (tokens/s) |
|---|---|
| about 6,800 | 92 to 110 |
| 4,246 | 49 |
| 2,954 | 33 |

RAM was not measured alongside these three, so don't read them as a rule. Run 6 had only 4,346 experts on the card and still wrote at about 90, probably because the rest were in RAM. [RAM decides the speed](ram-decides-speed.md) compares runs 5 and 6 in detail.

### If the mouse won't move

Windows-MCP 0.9.1 has a fault. If you move the mouse just after clicking Allow, every later mouse or keyboard call can fail with `CONTROL_PREEMPTED` and `state: ai`. I reproduced it in a small test of its control code.

Windows-MCP has since [fixed it](https://github.com/CursorTouch/Windows-MCP/pull/753), but on 1 January 2027 no release contained the fix yet. Use a release newer than 0.9.1 once there is one. I applied that fix and [a related one](https://github.com/CursorTouch/Windows-MCP/pull/770) to my copy of 0.9.1. The small test then passed, and so did Windows-MCP's own 534 control tests. I haven't yet repeated a full desktop job with it.

jkind9 first reported this to me. [Their workaround on the NVIDIA PC](t3-qwen4.md#test-mouse-control-separately) waited a second after approval and released a stuck control session. PR 753 honours the grace period after Allow and retries the visual acknowledgement when it failed. PR 770 fixes a separate race when a hook sees control end. jkind9 compared these fixes with the workaround, but hasn't run them. Use the upstream fixes and keep takeover protection on.

### What didn't clearly help

- **Shorter screen text.** Removing the taskbar and padding cut the tool's text by 28%. Together with the advice to batch actions, the model wrote 30% less. The run still took longer, because it wrote more slowly that time.
- **A thinking limit of 600 tokens.** It applied to 58 requests and none reached it.

By then the model was busy for only about 60 to 70% of the time. The rest was mostly programs opening and tools waiting.

## Browser

I used the [Playwright MCP](https://github.com/microsoft/playwright-mcp) server, set up as version 0.0.87, with Microsoft Edge. Six jobs cover reading a table, filling in a form, logging in, clicking, running a line of JavaScript and following links. IQ3_S scored 12.5 of 12.5 in 2.4 minutes, in one run on 18 December, with Strata engine 0.1.79.

The browser tools give the model the page as text, so it doesn't need to see. This is much quicker than screenshots.

## Jobs that need eyes

Some things can't be read as text, such as a chart drawn as a picture. I made three: click the green triangle among six shapes, read an unlabelled bar chart, and read a clock face. Qwen4 passed all of them in both runs, in 199 and 318 seconds. It missed some clicks at first. [Clicks that miss](screenshot-coordinates.md) explains why and how to fix it.

The picture reader can run on the processor, which frees graphics memory. The Strata version I had didn't offer that for Qwen4, so I patched mine, and one picture took 5.5 seconds to read. Newer versions offer it.

## Traps

| What you see | Likely cause |
|---|---|
| Black screenshots | The monitor is off, or a full-screen overlay is covering the screen |
| Clicks do nothing | An overlay is taking them, or a window running as administrator is in front, such as Task Manager |
| A job hangs in Notepad | A "path not found" message is open behind the window |
| Clicks land in the wrong place | The picture is [shrunk twice](screenshot-coordinates.md) |

## What to do

1. Get the model running at full speed first.
2. Use a shell command when one will do, the browser tools for web pages, and the desktop tools for the rest.
3. Prefer text to screenshots. In one run a reply took 4 seconds after a click, 14 after a screenshot and 19 after a full text dump of the screen, so ask for either only when needed.
4. Start with one harmless job, such as a sum in Calculator, and watch it.

## What this doesn't show

- The desktop test has five simple jobs on one PC. It doesn't cover long or risky work.
- Runs 2 to 7 each changed something, so no setup was repeated exactly.
- I haven't tested desktop clicking through Claude Code.
