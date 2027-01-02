# The guide

Eight steps to get a big AI model running well on a gaming PC. Each step links to the wiki if you want the reasons.

It is written for Windows 11, a 16 GB graphics card and 32 GB of RAM, because that is what I tested.

**It is for both AMD and NVIDIA cards.** Mine is AMD, so the NVIDIA notes come from Strata's documentation and other people's results, not my own tests. An RTX 20 series card or newer is best, ideally with 12 GB or more. The [NVIDIA page](wiki/nvidia.md) has the details.

You also need an SSD with about 60 GB free. The model takes about 40 GB, and setting it up needs more for a while.

**This guide was last updated on 2 January 2027, and this software changes every few days.** Most of my results came from Strata 0.2.31 to 0.2.35, and the newest from 0.2.49, with the model set up by hand. [This list](wiki/versions.md) gives the versions for each test. I took the button names below from the code of version 0.2.44, and haven't tried that version. If something has moved, Strata's [install guide](https://github.com/Niko1221/Strata/blob/main/docs/INSTALL.md) wins.

**Three words you'll need.** A *token* is about three-quarters of a word, and speed is measured in tokens per second. *Loading* a model puts it into memory, and *unloading* it gives the memory back. The *context* is how much text the model can hold at once.

## 1. Choose your route

| | Easy route | Big route |
|---|---|---|
| Model | Gemma 4 12B QAT | Qwen4-35B-A3B, version GSQ-RCO-IQ3_S |
| Runs in | [LM Studio](https://lmstudio.ai) | [Strata](https://github.com/Niko1221/Strata) |
| Good for | Questions and writing, with graphics memory to spare | Coding, longer jobs and using tools |
| Fits on the card? | Yes, on a 16 GB card. It used up to 10.6 GB on mine | No. It is shared between the card and RAM |

**For the easy route,** install LM Studio, search in it for "Gemma 4 12B QAT", download it and start a chat. Step 7 will help you too. The rest of this guide is for the big route.

*More: [Choosing a model](wiki/choosing-a-model.md)*

## 2. Make room

This is the step that matters most, and it comes before the model.

The model is too big for the graphics card, so part of it sits in RAM. If RAM is short, that part is read from the SSD instead, which is far slower. Strata decides how much RAM to use **once, when the model loads**. Closing programs afterwards doesn't help until you load it again.

1. Close what you don't need, above all games, browsers, video players and screen recorders. They use graphics memory as well as RAM.
2. Open Task Manager, then **Performance**, then **Memory**, and read "Available". On my PC about 18 GB was fast and about 12 GB was slow. I haven't found the exact point between them.
3. Make Windows let go of memory that programs aren't using. This was one of my biggest wins.
   - On this project's main page, choose **Code**, then **Download ZIP**, and unzip it.
   - Open the `tools\router` folder in File Explorer, type `powershell` in the address bar and press Enter.
   - Save your work, then run:

     ```
     powershell -ExecutionPolicy Bypass -File trim-ram.ps1
     ```

   It shows the available RAM before and after. Other programs may feel slow for a moment when you go back to them. Load the model straight away, before the RAM fills up again.

Do this every time you load the model. My [router](tools/router/README.md) can run step 3 for you.

*More: [RAM decides the speed](wiki/ram-decides-speed.md)*

## 3. Install and load the big model

1. Update your graphics driver and restart the PC. On an NVIDIA RTX card you need driver 580 or newer.
2. Open Strata's [latest release](https://github.com/Niko1221/Strata/releases/latest) and download the file ending in `windows-x64-setup.exe`. Run it.
3. On first start, let it download the engine for your graphics card. It picks the AMD or NVIDIA one.
4. When the welcome screen appears, choose **Go straight to the app**, then open **Models**.
5. Find **Qwen4-35B-A3B** and choose **GSQ-RCO-IQ3_S (ISTA-DASLab GGUF)**. The letters name one compressed version, so match them exactly. Strata may say it is meant for bigger cards. It ran well on my 16 GB card because part of it sits in RAM.
6. Under **Computer use**, choose **Full performance**. The other choice, **Leave room for my work**, holds back some RAM and graphics memory.
7. Check that **Conversation context** says 128K. This is how much of a chat the model can remember. In my tests it still recalled facts from near the start at 121K tokens, and it cost only about 1 GB of the card.
8. Set **Drafting** to **DFlash2** if it is offered, and let it download. Otherwise leave it on **Auto**. A drafter is a tiny model that guesses ahead for the big one, and it is a large part of the speed. DFlash2 was [the faster one here](wiki/settings-tried.md#dflash2-or-mtp-for-qwen4), above all for code.
9. Press **Download & load**. The model loads as soon as the download finishes. The download takes a while, so press **Unload** afterwards, repeat step 2 of this guide (**Make room**) and load it once more.

*More: [Settings I tried](wiki/settings-tried.md)*

## 4. Learn your normal speed

In Strata's chat, ask for about 400 words on anything, twice. Note the **tok/s** figure under the second reply, because the first one after loading is often slower.

On my PC a healthy load wrote at 83 to 97. That was engine 0.1.79 to 0.1.85. With DFlash2 and engine 0.1.101 it wrote prose at 96 to 108. I had lowered one of Strata's RAM reserves by hand, so yours may be slower with the app's own settings. On NVIDIA, [other people's results](wiki/nvidia.md#speeds-other-people-got) run from under 20 on an 8 GB card short of RAM to over 400 on an RTX 5090. What matters is knowing your own figure.

| What you see | Likely cause | What to do |
|---|---|---|
| Slow from the start, and the SSD is busy | Too little RAM when it loaded | Unload the model, free some RAM and load it again |
| It was fast before, and is now much slower | Other programs are using the graphics card's memory | Close them, then unload and load again. If it keeps happening on NVIDIA, [try these settings](wiki/nvidia.md#if-the-card-gets-overfull) |
| Long pauses in a long chat, then normal speed | The app is summarising the chat | Step 6 |

*More: [Graphics memory spill](wiki/graphics-memory-spill.md) and [Windows troubleshooting](wiki/windows-troubleshooting.md)*

## 5. Connect a coding agent

A chat window is only the start. An agent such as Codex lets the model read files, write code and run commands.

> **Mind what you allow.** An agent can change files and run commands on your PC. Keep its approval prompts on until you trust it, and work in a folder you have backed up.

1. Install [Node.js](https://nodejs.org). Then open the Start menu, type `cmd` and open **Command Prompt**. This window is the *terminal*. (PowerShell often blocks this command on a new PC.) Run:

   ```
   npm install -g @openai/codex
   ```

2. In Strata, open **More**, then **Serving**. Copy the **API base URL** and the **Model ID**.
3. In File Explorer, type `%USERPROFILE%` in the address bar. Open the `.codex` folder there, or make one. If you use a separate Codex home, edit that folder instead.
4. Open `config.toml` in that folder with Notepad. If it exists, make a copy first. You can put the copy back to return to your old settings. If it doesn't exist, make a new file. When you save it, set **Save as type** to **All files** and name it `config.toml`.
5. Put these lines at the top, with your own Model ID:

   ```toml
   model = "your-model-id"
   model_provider = "strata"
   approval_policy = "on-request"
   sandbox_mode = "workspace-write"
   ```

   And these at the end, with your own API base URL:

   ```toml
   [model_providers.strata]
   name = "Strata"
   base_url = "http://127.0.0.1:PORT/v1"
   wire_api = "responses"
   requires_openai_auth = false
   stream_idle_timeout_ms = 600000
   ```

   If one of these names is already in the file, change that line instead of adding a second one. This assumes you haven't set an API key in Strata. A new install doesn't have one.
6. Make an empty folder and open it in File Explorer. Type `cmd` in the address bar and press Enter, then run `codex`. Ask for something small, such as "write a script that counts the words in a text file, and test it".

Codex may warn that it has no metadata for your model. That is expected with a local one. If every command it runs fails, add these lines at the end of `config.toml` and start Codex again:

```toml
[windows]
sandbox = "unelevated"
```

I've used Codex most. Claude Code also works, and [this setup](tools/claude-code-local/README.md) keeps it apart from your normal account. If you switch between models, my [router](tools/router/README.md) loads the right one when an app asks for it.

*More: [Engines and apps](wiki/engines-and-apps.md)*

## 6. Give it a long memory

When the context fills up, the agent stops to summarise the chat. Those summaries were the slowest moments in my long jobs.

1. You set Strata's context to 128K in step 3. Codex must be told too, or it will still summarise early. Add these near the top of `config.toml`, under the `model` line:

   ```toml
   model_context_window = 131072
   model_auto_compact_token_limit = 118000
   ```

2. Start a new chat for each new job.

*More: [Long chats](wiki/long-chats.md), including a setting that makes the summaries themselves faster*

## 7. Ask well

- **Keep standing instructions short.** A few lines about tone, honesty and following the request are enough.
- **Name the check you want,** such as "run the tests before you finish". Don't tell the model to check everything. With an earlier version of Qwen4 that helped short questions, but one long coding job scored 30 out of 39 instead of 38 and took three times as long.
- **For sums, ask it to write a small script.** In the one case I timed, that was faster than long thinking, and right.

*More: [Instructions and thinking](wiki/instructions-and-thinking.md)*

## 8. Add tools one at a time

Tools let the model search the web, use a browser or control Windows. Most come as "MCP servers", small programs that the agent starts for you. Each one is another thing that can fail without telling you.

1. Add one tool. This command, run in Command Prompt, adds a browser to Codex:

   ```
   codex mcp add browser -- npx @playwright/mcp@latest --isolated
   ```

   `--isolated` gives the model a fresh browser that isn't signed in to anything.
2. Ask for something that needs it: "Use the browser tool to open example.com and tell me the title".
3. Check that the tool was really used. A model can get the right answer another way.
4. Repeat that check after every Strata or Codex update.

**Keep the start of the chat small.** Every tool you add is described to the model before you type anything, and that uses up its memory. Codex's cloud apps are the worst for this. If you don't use them, add this at the end of `config.toml`:

```toml
[features]
apps = false
```

With several tools, it is better to let the agent [search for them when needed](wiki/tool-calling.md#tool-lists-fill-the-prompt). My chats went from 38,000 tokens or more at the start to about 3,400.

**If Qwen4 finds a tool but doesn't use it,** that is probably a [known fault](wiki/tool-calling.md), not a weak model. It happens when Codex is set to search for tools instead of listing them. If the tool is missing on the first turn, [check that the server is ready](wiki/t3-qwen4.md#check-tools-on-the-first-turn).

Letting a model control your mouse and keyboard works too. Leave it until last, read the [safety advice](wiki/desktop-and-browser.md#safety-first) and stay at the PC.

## Let an AI tune it for you

Most of my speed came from settings I would never have found alone. If you have Codex or Claude Code with a good cloud model, ask it to help. Something like:

> My local model runs in Strata on this PC. Read its logs and settings, and measure its speed. Then change one setting at a time, measure each change, and keep only what helps. Back up every file before you change it, and ask me before you change anything outside Strata.

Ask to see the measurements. AIs give confident advice that is wrong: one told me that Qwen4's drafter did nothing, and testing showed that it made writing about 55% faster.

## If you change anything else

Measure before and after, change one thing at a time, and repeat your first setup at the end. One of my jobs took 27 minutes once and 73 another time with nothing meaningful changed, so a single quick run proves very little.

*More: [Settings I tried](wiki/settings-tried.md) and [Testing models](wiki/testing-models.md)*
