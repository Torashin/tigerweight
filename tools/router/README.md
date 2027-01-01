# The router

A small local server that loads the right model when an app asks for it.

[Strata](https://github.com/Niko1221/Strata) runs one saved setup, called a profile, at a time. The router sits between your apps and Strata. When an app asks for a model, the router stops the current one, starts the right profile and passes the request on. It understands the OpenAI-style APIs (`/v1/chat/completions` and `/v1/responses`) and the Anthropic-style one (`/v1/messages`).

## Why I use it

- **I pick a model in the app, and it loads.** I don't have to open Strata, stop one model and start another.
- **It makes room first.** Before each load it can ask Windows to [move idle programs' memory out of RAM](../../wiki/ram-decides-speed.md#the-trick-make-windows-let-go), so that more of the model fits.
- **One address for everything.** Codex and Claude Code speak different formats, and both can use it.
- **Small jobs don't cause a swap.** Apps ask for chat titles in the background, sometimes from another model. The router can give those to the model that is already loaded.
- **It can restart a model that has slowed down.** It does this between messages. In my one test, speed recovered only when the router also made more room on the card.
- **You can control it from the chat.** Type `/status`, `/reload` or `/unload`.

Most of these are switches that you turn on below. If you use one model and don't mind running the RAM script yourself, you don't need the router.

## Set it up

You need Windows, Strata with at least one saved profile that already works, and a current version of [Node.js](https://nodejs.org). I use version 26. There is nothing else to install.

1. On the main GitHub page choose **Code**, then **Download ZIP**, and unzip it.
2. In the `tools\router` folder, copy `settings.example.json` and name the copy `settings.json`. Open it in Notepad.
3. Find your profile names. They are the files in `%APPDATA%\Strata\profiles`, without the `.json`.
4. Under `models`, replace the two example lines. The left side is any name you like for the model. The right side is the Strata profile name. If you have only one profile, delete the second line and the comma at the end of the first.
5. Open one of the profile files. Its `source_config` line points to another file, called the run configuration, which holds the model's settings. Check that its `port` is the same as `enginePort` in `settings.json`.
6. Open the main unzipped folder in File Explorer, type `cmd` in the address bar and press Enter. Type `npm run router`. Leave the window open; it stays quiet, and messages go to `tools\router\router.log`.
7. Open `http://127.0.0.1:8094/health` in a browser. It should show `"ok":true`.
8. In your app, set the server address to `http://127.0.0.1:8094/v1` and the model to the name you chose on the left. Some apps want the address without `/v1`.

The router accepts connections only from your own PC, and it has no password. Any program on the PC can use it, and a web page open in your browser may be able to send it requests too.

## Optional features

Turn a feature on by setting its flag to `"1"` under `flags` in `settings.json`, then restart the router. The example file turns on the first two. "Tested" means tested on my PC (RX 9060 XT 16 GB, 32 GB RAM), in the private version this router was copied from.

| Flag | What it does | How far it was tested |
|---|---|---|
| `ROUTER_CHAT_COMMANDS` | Answers `/status`, `/reload` and `/unload` typed as a chat message, without using the model. `/status` asks the engine whether the model is still in memory | Through Codex. Claude Code keeps `/status` for itself, so use [these commands](../claude-code-local/README.md) |
| `ROUTER_POLICY_NO_SWITCH_AUX` | Lets the loaded model write chat titles and summaries, so they don't cause a model switch. Doesn't apply to `/v1/chat/completions` | In daily use |
| `ROUTER_TRIM_RAM_AT_LOAD` | Before the router starts a profile, asks Windows to move other programs' memory out of RAM. They take back what they use | In daily use. It gained 0.5 to 2.6 GiB when 17 GiB or more was already available. In a separate test [on a full PC](../../wiki/ram-decides-speed.md#does-the-script-help-on-a-full-pc), it gained 3.5 to 4 GiB |
| `ROUTER_VRAM_SPILL_RELOAD` | Restarts the model between messages when its speed collapses. One cause is a [spill](../../wiki/graphics-memory-spill.md): Windows has moved the model's graphics memory into ordinary RAM | One deliberate spill. Together with the sizing flag below, speed recovered from 13 to 15 tokens/s to 60 to 63. The reload alone didn't help |
| `ROUTER_CACHE_REWARM` | After a reload, reads the last conversation again so the next answer starts sooner | Helped one model (first word after 0.7 s instead of 15.2 s) and did nothing for another |
| `ROUTER_VRAM_SIZE_AT_LOAD` | Leaves room for other programs' graphics memory. It adds profiles ending in `-sized` to Strata | On older Strata engines (0.1.79 and 0.1.73). Works only for profiles that use `--vram-reserve` or `--vram-experts-gb`. Profiles with only `--vram-reserve-mib`, including the Qwen4 version in [the guide](../../guide.md), are left alone |

> **Before you turn on RAM trimming:** it touches every program it is allowed to. Programs can feel slow for a moment when you go back to them. Save your work the first time.

Trimming doesn't run when Strata reloads an idle model by itself, because the router isn't involved.

The memory flags have more settings, listed with their defaults in [`guard-config.mjs`](guard-config.mjs). They were tuned for my 16 GB AMD card. On a card with a different amount of memory, set `ROUTER_VRAM_CARD_MIB` before you use `ROUTER_VRAM_SPILL_RELOAD`: about 400 below your card's memory in MiB (mine is 15900). The router hasn't been tested [on NVIDIA](../../wiki/nvidia.md#what-carries-over-from-my-amd-card). The memory readings also need Windows to use English performance counter names. There are a few more flags for AI agents in [`policies.mjs`](policies.mjs).

> **Be careful with `ROUTER_POLICY_THINKING_BUDGET`.** Its defaults include limits that [did harm in my tests](../../wiki/long-chats.md#what-didnt-work), such as cutting chat summaries short. If you turn it on, also set `ROUTER_COMPACTION_MAX_OUTPUT` to `"0"`, `ROUTER_COMPACTION_EFFORT` to `"high"` and `ROUTER_THINK_AFTER_TOOL` to `"0"`. Those are the values I use.

One change is always on. For Anthropic-style requests that carry no tools and don't ask for thinking, such as chat titles, the router turns thinking off. Otherwise the short answer allowance can be used up before any answer appears.
