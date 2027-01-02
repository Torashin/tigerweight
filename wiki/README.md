# The wiki

Everything I learned while getting big AI models to run on a gaming PC, including what didn't work. If you only want to get going, read [the guide](../guide.md) instead.

## How it went

**Finding a model that fitted (9 to 13 December 2026).** I began with LM Studio and models small enough for the card. Gemma 4 12B was quick and simple but weak at coding. Bigger models knew more but ran out of memory, or out of time. A drafter, a tiny model that guesses ahead for the big one, nearly doubled the speed of two of them. The app around the model turned out to matter too: a bigger one, Inkling, scored 18 of 20 on its own and 14 through one assistant app. → [Choosing a model](choosing-a-model.md), [Engines and apps](engines-and-apps.md)

**Going bigger (13 to 15 December).** Strata made Qwen4 35B possible by sharing it between the graphics card and RAM. It wrote at only 10 tokens per second without its drafter and 15 with it. I had an AI go through the logs and test one setting at a time. Windows had been moving the model off an overfull card. Putting *less* of the model on the card made it more than four times faster. → [Graphics memory spill](graphics-memory-spill.md)

**Making it useful (14 to 17 December).** As a coding agent, the model found tools and then didn't use them. That looked like a weak model. It was a fault in how the server listed the tools. A new chat was also starting with 38,000 tokens or more of tools and instructions. Searching for tools on demand and cutting the instructions brought that down to about 3,400. Long jobs stalled whenever the app summarised the chat, and most of my clever ideas for that did nothing. An instruction to check its work helped short answers and broke long jobs. → [Tool calling](tool-calling.md), [Long chats](long-chats.md), [Instructions and thinking](instructions-and-thinking.md)

**Choosing by testing (15 to 18 December).** I built tests that behave like real work. They caught real faults, and they also fooled me several times. Qwen4 came out clearly ahead of the other models, mostly because it was as good as the best and about three times as fast. Its own versions scored too closely to separate, so I chose the fastest. → [Testing models](testing-models.md)

**Letting it use the PC (20 to 21 December).** The model could control Windows, but five small jobs took half an hour. I shortened its screen text and changed its instructions. Neither made it quicker. The next day, with much more RAM and graphics memory free and two settings changed, the same jobs took eight minutes. A separate test showed why RAM matters so much: once Windows had moved idle programs' memory to the drive, the same settings ran twice as fast. The router now asks Windows to do that before every load. → [RAM decides the speed](ram-decides-speed.md), [Desktop and browser control](desktop-and-browser.md), [Clicks that miss](screenshot-coordinates.md)

**Where I ended up:** Qwen4 in Strata, with Codex as the agent, T3 Code as the window and my own [router](../tools/router/README.md) between them. I may still move from Codex to Claude Code, which [scored the same but was usually slower](engines-and-apps.md#codex-or-claude-code).

**The lesson that kept coming back:** the hardware could do far more than it did on day one. When a local model seems slow or stupid, let an AI read the logs and measure. The cause was usually memory, or what the server really sent to the model.

## Names you will meet

- **Qwen4 IQ3_S** is the version of Qwen4 35B I use now, and the one in the guide.
- **Qwen4 Compact** is a smaller version I used before it. Many early tests used it.
- **UD-IQ4_XS** is another version of Qwen4 that I compared.
- **Inkling** (Inkling 2 Mini) is another large model that runs in Strata.

## All pages

**Speed and memory**
- [RAM decides the speed](ram-decides-speed.md): the same settings, at twice the speed
- [NVIDIA cards](nvidia.md): what differs from my AMD card, and speeds other people got
- [Qwen4 on a 16 GB NVIDIA card](t3-qwen4.md): jkind9's T3 Code setup and speeds, using an engine called Basalt
- [Graphics memory spill](graphics-memory-spill.md): when the card is overfull and nothing tells you
- [Settings I tried](settings-tried.md): what helped, did nothing or made it worse

**Models and apps**
- [Choosing a model](choosing-a-model.md): scores, speeds and what I dropped
- [Engines and apps](engines-and-apps.md): Strata, LM Studio, llama.cpp, Brilliance, Caldera, Codex, Claude Code, OpenCode and OpenClaw

**Getting work done**
- [Long chats](long-chats.md): context, summaries and the prompt cache
- [Instructions and thinking](instructions-and-thinking.md): what to tell the model, and how to limit its thinking
- [Tool calling](tool-calling.md): when the model finds a tool and doesn't use it
- [Desktop and browser control](desktop-and-browser.md): letting it use the PC, and doing so safely
- [Clicks that miss](screenshot-coordinates.md): why clicks land in the wrong place
- [Making pictures](making-pictures.md): two picture models on the same card, and what made them faster

**Checking and fixing**
- [What was tested with what](versions.md): dates and software versions for every test, and which results are likely to go out of date
- [Testing models](testing-models.md): how I tested, and how the tests misled me
- [Windows troubleshooting](windows-troubleshooting.md): symptom, cause and fix
- [Open questions](open-questions.md): what is still unproven

## The test PC and software

Unless a page says otherwise: AMD Radeon RX 9060 XT 16 GB, Ryzen 7 5700X3D (8 cores), 32 GB RAM, NVMe SSD, Windows 11, December 2026 and early January 2027. Software changed along the way, so each page gives its versions, and [one page](versions.md) lists them all.
