# Graphics memory spill

**If a model suddenly writes several times slower than it should, check whether the graphics card is overfull.** Leaving more graphics memory free made Qwen4 4.6 times faster here, even though less of the model then fitted on the card.

*Tested with: Strata 0.2.31, with engine 0.1.79 for Qwen4 and 0.1.73 for Inkling, 14 to 17 December 2026. Newer versions may behave differently. [All versions](versions.md).*

## What happens

Windows doesn't always refuse when programs ask for more graphics memory than the card has. It can move some of it into ordinary RAM and call it "shared GPU memory". The card then has to fetch that data across the motherboard each time it needs it. I call this a spill.

Strata, the program that runs the model, already splits a big model between the card and RAM. It chooses the parts used least for RAM. Windows doesn't know which parts matter, so its choice can be much worse.

## The measurements

This was Qwen4 35B "Compact" in Strata (engine q4_lite 0.1.79) on an RX 9060 XT 16 GB, 15 December 2026. The setting `--vram-reserve` tells the engine how much of the card to leave alone. A token is a piece of a word, about three-quarters of one on average.

| Reserve (MiB) | Loads | Writing speed (tokens/s) | Reading an 8K prompt (tokens/s) |
|---|---|---|---|
| 2048 | 2 | **14 to 15** | 1,280 and 1,289 |
| 3072 | 1 | 41 to 47 | 565 |
| 3584 | 2 | 64 to 73, then 41 to 47 | 1,155 and 587 |
| 4096 | 2 | 63 to 72 | 1,013 and 1,024 |
| **4608** | 2 | **63 to 71** | 1,140 and 1,082 |
| 6144 | 1 | 54 to 57 | 861 |

- At 3584 one load was fine and the other spilled. That is too close to the edge.
- At 6144 nothing spilled, but too much of the model was in RAM, so it slowed again.
- With a 43K prompt the gap was the same: 12 to 15 tokens/s at 2048, and 60 to 69 at 4608.
- Reading an 8K prompt was 10 to 20% slower at 4608 than at 2048. At 43K the two were equal.

I chose 4608 over 4096 to leave room for other programs.

## How to recognise it

- **Writing speed collapses**, often to a quarter. It stays slow until the model is reloaded.
- **Dedicated GPU memory in Task Manager is close to the card's limit.** Mine tops out at about 15.9 GB. This sign isn't reliable: one slow load showed only 14.0 GB in use.
- **Shared GPU memory rises** while the model is working. It is never zero with Strata, because the engine's own RAM copy counts as shared. Compare it with a healthy load.

Slow writing can also come from [too little free RAM](ram-decides-speed.md). In that case the drive is busy.

## Why the engine doesn't prevent it

The engine asks the graphics driver how much memory is free. On my PC the answer ignored other programs. The log said 12.44 GiB free on all 66 starts I checked, while other programs' use varied from 2.4 to 3.7 GB.

The engine then sizes its share once, at load. It adds its drafting model and work areas afterwards, from the same reserve.

So the right number moves with your other programs. The 4608 setting spilled again the next day, when other programs held 3.7 GB, and 5632 fixed it. The day after, 5632 spilled and 6656 fixed it.

## When it comes back

On 17 December, with the same engine, I opened windows on purpose to fill the card.

| Situation | Writing speed (tokens/s) |
|---|---|
| 70 windows opened **after** the model loaded | 64 to 71, no spill |
| 70 windows open **before** it loaded, old reserve | 14 to 15 |
| Reloaded with the same reserve | 14 to 15 |
| Reloaded with the reserve recalculated (7616) | 46, then 60 to 63 |

Reloading alone doesn't help. The reserve has to change too.

## Other engines behave differently

**Strata's other Qwen4 engine** runs the GGUF builds, which are the ones I use now. Its setting is `--vram-reserve-mib`, which looks almost the same. A larger reserve only made it slower. With other programs holding about 3.6 GB, it wrote 34 to 41 tokens/s at 1024, 29 to 32 at 2048 and 24 to 25 at 3072. Don't copy the numbers above to it.

**Inkling's engine** (0.1.73) ignored the reserve on my AMD card. It takes `--vram-experts-gb`, the amount of model to put on the card, exactly as written. Its conversation memory grows by about 1.4 GB by 44K tokens, so it can start well and spill later:

| Model on the card (GB) | 6K prompt | 30K prompt | 44K prompt |
|---|---|---|---|
| 8.6 | 41 tokens/s | 25 | 16 |
| 7.6 | 32 | 32 | 25 to 32 |
| 7.0 | not run | not run | 9 to 12 |

A small spill isn't always the worst choice. With 3.1 GB held by other programs, 7.6 GB spilled 440 MiB at 44K and still wrote 19.0 tokens/s. The 7.1 GB setting didn't spill and wrote 18.3.

## What to do

1. Close programs that use graphics memory: browsers, video players, recorders and game launchers.
2. Load the model and time a reply of a few hundred tokens. Note the speed as your healthy figure.
3. **If you use the Qwen4 version from the guide, stop there:** close programs and reload. On my AMD card, raising `--vram-reserve-mib` made it slower. On NVIDIA, follow [these steps](nvidia.md#if-the-card-gets-overfull) instead.
4. For the other two engines, change the setting. Raise `--vram-reserve` by 512 and reload, but only for the Compact engine. For Inkling, lower `--vram-experts-gb` by 0.5.
5. Stop when the speed stops improving.
6. Or let the [router](../tools/router/README.md) do it. For the Compact engine it sets the reserve to other programs' use plus 2,000 MiB, and never less than 4608. For Inkling it lowers the amount on the card. It leaves `--vram-reserve-mib` alone.

## What this doesn't show

- One PC and one card. The limits will differ on others. NVIDIA cards spill too, and have [a driver setting against it](nvidia.md#if-the-card-gets-overfull).
- The raw logs of the 15 December table weren't kept, only the results. Those of the 17 December tests were.
- I haven't repeated the sweep on a newer engine.
- I didn't test a game or a video starting while a model was running.
