# Desktop and browser control

**Qwen4 can control a real Windows desktop and a browser, and it passed every check in six of nine desktop runs.** In one of the other three, a person probably touched the mouse or keyboard. The big speed gain came from fixing memory, not from clever prompting. It controls your actual PC, so read the safety section first.

*Tested with: Strata 0.2.31 to 0.2.35 and Codex 0.177.4, 18 to 21 December 2026, then Strata 0.2.49 and Codex 0.180.0 on 2 January 2027. Windows-MCP was 0.9.1 throughout, with two later fixes added for January. Newer versions may behave differently. [All versions](versions.md).*

## Safety first

- **The model has your mouse and keyboard.** It can click anything you could click. Close anything private and stay near the PC.
- **A sandbox doesn't cover the desktop.** Codex can limit what shell commands do. That limit doesn't apply to anything done through a desktop tool. Windows-MCP also includes PowerShell, registry, process and file tools, and those aren't limited either.
- **Claude Code has no sandbox on Windows.** It asks before a command, unless you have given it full access.
- **Use a separate browser profile** that isn't signed in to anything. A web page can contain text written to trick the model.
- **Leave out tools you don't need.** For Windows-MCP, I list the allowed ones in Codex's `config.toml` (below). I keep file upload and "run any code" switched off in the browser server.
- **Tell the model to stop if you take over.** My instructions say to stop and ask when the tool reports that control was interrupted.
- **Don't approve every click on the same PC.** The prompts do show in my chat app, T3 Code, but [moving the mouse to approve one cancels the job](#approving-each-click-doesnt-work-on-the-same-pc).

## Desktop

To install the server, follow [its own instructions](https://github.com/CursorTouch/Windows-MCP). Then add an allowed list to its section in Codex's `config.toml`. This one leaves out the PowerShell, registry, process and file tools:

```toml
enabled_tools = ["Snapshot", "Screenshot", "Click", "Type", "Scroll", "Move", "Shortcut", "Wait", "WaitFor", "App", "Clipboard", "MultiSelect", "MultiEdit", "ControlStatus", "DisplayInventory"]
default_tools_approval_mode = "prompt"
```

It is still not a full barrier. A model that can click and type can open a terminal like you can.

### Approving each click doesn't work on the same PC

With `"prompt"`, Codex asks before every click. Windows-MCP also watches for a person using the mouse, and treats that as you taking over. So moving the mouse to approve the second action takes control away from the model. On 2 January 2027 a Calculator job stopped this way at its first click, with the code `USER_CONTROL`. (Codex 0.180.0, and Windows-MCP 0.9.1 with the two fixes below.)

There are two ways round it:

- **Approve from another device**, such as a phone, if your chat app allows it. I haven't tried this.
- **Set it to `"approve"`** and rely on Windows-MCP's own protection. It shows one box before it takes control, and you can take over at any time by moving the mouse. My scored runs used this setting, with nobody answering the box. I then ran the Calculator job from T3 Code and answered the box myself. All seven clicks worked and the answer was right, in about a minute. That run used T3 Code's full access mode, which also skips the prompts but lifts the limits on shell commands too. The setting here is narrower, so prefer it.

The second way is looser. You no longer see each action first, and **if nobody answers the box, control starts by itself after 10 seconds.** Use it only while you are watching, with private windows closed.

I used Windows-MCP with Codex and Qwen4 IQ3_S. The test has five jobs worth 8.5 points: save a file in Notepad, do a sum in Calculator, rename a file, copy text between two documents, and read a value from Settings. The shell couldn't write to the test folder, so the file jobs needed the desktop tools.

| Run | Score | Minutes | What changed |
|---|---|---|---|
| 1 | 3.5 | 12.4 | Found tools couldn't be called ([why](tool-calling.md)) |
| 2 | 8.5 | 20.6 | That fault fixed |
| 3 | 5.5 | 37.7 | Notepad reopened old tabs left by run 2 |
| 4 | 8.5 | 27.5 | Test cleaned up after itself |
| 5 | 8.5 | 31.9 | Shorter screen text, and advice to do several actions in a row |
| 6 | 8.5 | **8.4** | More free RAM and graphics memory |
| 7 | 8.5 | 8.0 | Limit on thinking after each desktop action |
| 8 | 7.5 | 8.3 | Newer versions, DFlash2, and the two mouse fixes below. I was probably still using the PC during one job |
| 9 | 8.5 | **7.2** | Same as run 8, with nobody at the PC |

Runs 1 to 5 were on 20 December 2026, runs 6 and 7 the day after, and runs 8 and 9 on 2 January 2027.

**Run 8 shows the takeover protection working.** Windows-MCP reported that a person had taken control while File Explorer was opening. Qwen4 stopped and asked before going on, so that job scored nothing. It also opened the wrong program from the taskbar once, and closed it again. Partway through, other programs took another 0.9 GB of the card and writing fell from about 105 to 37 tokens/s. My own model switcher noticed and reloaded the model, which took just over a minute, and the job still passed.

In run 9, Settings was already open on the right page, left over from run 8. That made the last job about a minute quicker, so don't read run 9 as a real speed gain over run 7.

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

Windows-MCP has since [fixed it](https://github.com/CursorTouch/Windows-MCP/pull/753), but on 1 January 2027 no release contained the fix yet. Use a release newer than 0.9.1 once there is one. I applied that fix and [a related one](https://github.com/CursorTouch/Windows-MCP/pull/770) to my copy of 0.9.1. The small test then passed, and so did Windows-MCP's own 534 control tests. Runs 8 and 9 above used the patched copy, and the mouse and keyboard worked throughout. Those runs approve every action automatically, so they didn't repeat the exact fault, which needs a click on Allow. A short Calculator job where I did click Allow also worked, but I don't know whether the mouse moved straight afterwards.

jkind9 first reported this to me. [Their workaround on the NVIDIA PC](t3-qwen4.md#test-mouse-control-separately) waited a second after approval and released a stuck control session. PR 753 honours the grace period after Allow and retries the visual acknowledgement when it failed. PR 770 fixes a separate race when a hook sees control end. jkind9 compared these fixes with the workaround, but hasn't run them. Use the upstream fixes and keep takeover protection on.

### What didn't clearly help

- **Shorter screen text.** Removing the taskbar and padding cut the tool's text by 28%. Together with the advice to batch actions, the model wrote 30% less. The run still took longer, because it wrote more slowly that time.
- **A thinking limit of 600 tokens.** It applied to 58 requests and none reached it.

By then the model was busy for only about 60 to 70% of the time. The rest was mostly programs opening and tools waiting.

## Browser

I used the [Playwright MCP](https://github.com/microsoft/playwright-mcp) server, set up as version 0.0.87, with Microsoft Edge. Six jobs cover reading a table, filling in a form, logging in, clicking, running a line of JavaScript and following links. IQ3_S scored 12.5 of 12.5 in 2.4 minutes, in one run on 18 December, with Strata engine 0.1.79. On 2 January, with engine 0.1.101, it got every answer right again in 2.1 minutes. It scored 12 of 12.5, because it never used the page snapshot tool, which the test gives half a point for.

The browser tools give the model the page as text, so it doesn't need to see. This is much quicker than screenshots.

## Jobs that need eyes

Some things can't be read as text, such as a chart drawn as a picture. I made three: click the green triangle among six shapes, read an unlabelled bar chart, and read a clock face. Qwen4 passed all of them in both December runs, in 199 and 318 seconds, and again on 2 January in 137 seconds. It missed some clicks at first in December. [Clicks that miss](screenshot-coordinates.md) explains why and how to fix it.

The picture reader can run on the processor, which frees graphics memory. The Strata version I had didn't offer that for Qwen4, so I patched mine, and one picture took 5.5 seconds to read. Newer versions offer it.

## Traps

| What you see | Likely cause |
|---|---|
| Black screenshots | The monitor is off, or a full-screen overlay is covering the screen. An overlay program can [leave itself out of screenshots](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowdisplayaffinity), but it may still take the first click |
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
- Runs 2 to 8 each changed something. Only run 9 repeated the one before.
- Claude Code has done these jobs only twice. It got 8.5 both times, in 9.2 and 10.3 minutes, with [every click approved in advance](engines-and-apps.md#claude-code).
