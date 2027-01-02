# Windows troubleshooting

**If the model is slow, check free RAM and graphics memory before anything else.** The rest of this page lists faults I met on Windows 11, with the cause and the fix.

*Tested with: Windows 11, Strata 0.2.31 to 0.2.49 and Codex 0.177.4, December 2026 and 1 January 2027. Faults like these are often fixed by updates, so check for a newer version first. Newer versions may behave differently. [All versions](versions.md).*

## Slow or stuck

| Symptom | Cause | Fix |
|---|---|---|
| Writes several times slower than usual | The graphics card is overfull | [Graphics memory spill](graphics-memory-spill.md) |
| Slow, and the drive is busy | Too little RAM was free when the model loaded | [RAM decides the speed](ram-decides-speed.md) |
| Models are slow to load when a scheduled task starts the server | Possibly low priority: Windows gives it to scheduled tasks, and the model inherits it | [Raise the task's priority](../tools/router/README.md#if-windows-starts-it-for-you-raise-its-priority) |
| First answer after switching models takes a minute or more | The model file has left RAM and is read from the drive again | Normal. Leave more RAM free, or switch less often |
| Long pause in the middle of a long chat | The agent is summarising | [Long chats](long-chats.md) |
| Every shell command fails after about 50 seconds | Codex's Windows sandbox is refusing them | Set `windows.sandbox="unelevated"` in Codex (0.177.4). `elevated` also worked |

## Errors and crashes

| Symptom | Cause | Fix |
|---|---|---|
| "503" in the first few seconds after the router restarts | It is still clearing up the old model | Send the message again |
| Model won't load, and the card has vanished from the engine | Windows or AMD installed a graphics driver while it was running | Restart the PC. Install driver updates yourself, when no model is loaded |
| NVIDIA: the engine stops with "layer 21 never rang", or another number | Not known. Others have reported it | [A crash to know about](nvidia.md#a-crash-to-know-about) |
| Screen goes black for a few seconds during a chat | The graphics driver reset | See below |
| A local server stops overnight | Task Scheduler's battery rule, or its limit on retries | In the task's settings, turn off the battery rule and add a repeating trigger |
| You stop the scheduled task and the server keeps running | The task ended, but the program it started didn't | End that program in Task Manager |

## Commands and files

| Symptom | Cause | Fix |
|---|---|---|
| `/status` turns into a path such as `C:/Program Files/Git/status` | Git Bash rewrites words that start with `/` | Use PowerShell, or set `MSYS_NO_PATHCONV=1` |
| JSON given on the command line loses its quotes | Windows PowerShell 5.1 strips them for outside programs | Put the JSON in a file, or send it as input |
| Node can't read a file the model wrote | It was saved as UTF-16 | Save it as UTF-8. With PowerShell, add `-Encoding utf8` |
| A terminal window won't stay hidden | Windows Terminal ignores the "hidden" option | Start the program with `conhost.exe --headless` |

## Readings that mislead

- **Task Manager groups the model under the app that started it.** The memory you see against your chat app may be the model's.
- **"Shared GPU memory" is never zero with Strata.** It counts the engine's own copy in RAM.
- **Graphics memory counters have translated names** on a Windows that isn't in English. The router looks for the English names, so on such a PC it probably gets no readings. I haven't tested one.

## Screenshots and clicks

Black screenshots, ignored clicks and clicks in the wrong place are on [Desktop and browser control](desktop-and-browser.md#traps).

## The driver reset: an explanation I haven't tested

**I have never seen this fault on my PC.** This is from reading the source code and other people's reports. I put it at about two in three that it is right.

**The report.** On an RX 9070 XT, the driver reset when a Qwen4 chat reached about 29,000 tokens, with engine q4_lite 0.1.79 ([issue 9690](https://github.com/Niko1221/Strata/issues/9690)).

**The idea.** The engine's memory of the chat is called the K/V cache. It grows in blocks of 2 MiB. With the setting `--kv q4_0`, each entry is 1,152 bytes, which doesn't divide evenly into a block. Now and then an entry sits across the end of one block and the start of the next, which doesn't exist yet. Writing there is an error, and on Windows the AMD driver responds by resetting.

By my sums, this would happen when the cache reaches 7,281, 21,845, 29,127, 43,690 and 58,253 tokens. The third matches the report. An older report describes the same kind of bad write ([issue 8005](https://github.com/Niko1221/Strata/issues/8005)).

**Against it.** The same person passed 21,845 twice with no reset. Some other reported crashes were at sizes this doesn't predict.

**What to do:**

1. Use `--kv int8`. Its entries divide evenly, so this fault can't happen. The cache grew 30 times on my PC, up to 45,059 tokens, with no error.
2. If you must use `q4_0` on an older version, make the engine reserve the whole cache at the start. [Pull request 9147](https://github.com/Niko1221/Strata/pull/9147) by MarrasFederico passes that setting through. I haven't run it with a model. Strata removed that way of starting in 0.2.34, so the change is only for versions before that.
3. Don't change Windows' graphics timeout settings (TDR) in the registry for this. They deal with a card that is too slow to answer, not with a bad write.

Don't try to trigger it for fun. If the idea is right, it resets your graphics driver and can close other programs.
