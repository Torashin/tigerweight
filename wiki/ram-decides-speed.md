# RAM decides the speed

**The same model with the same settings ran about twice as fast when more RAM was free at the moment it loaded.** It wrote 34 to 44 tokens/s with 7.4 GiB available, and 83 to 97 with 14.0 GiB. This was one load of each, on one PC.

*Tested with: Strata engine 0.1.85, in app 0.2.35 on 20 December 2026 and 0.2.48 on 1 January 2027. Newer versions may behave differently. [All versions](versions.md).*

**Those are the engine's own readings, taken while it loads.** Task Manager showed more just before loading: about 12 GiB for the slow load and 18 GiB for the fast one. Use those two if you are checking Task Manager.

## Why it happens

Picture a workshop. The graphics card is the bench, RAM is the shelf behind you, and the SSD is a store room down the road.

A mixture-of-experts model has thousands of small blocks called experts, and it uses only a few for each word. The popular ones stay on the bench. When the model needs another, it takes it from the shelf. If the shelf is too small, it has to go to the store room, and the card waits.

Strata sets the size of the shelf once, when the model loads. It looks at how much RAM is available and keeps some of it back for Windows. The RAM it takes is locked, so it stays in use until the model unloads. Closing programs later doesn't make the shelf bigger; you have to reload the model.

## The test

- **PC:** RX 9060 XT 16 GB, Ryzen 7 5700X3D, 32 GB RAM, Windows 11
- **Model:** Qwen4 35B A3B, GSQ-RCO IQ3_S version, 128K context, except where the table says 48K
- **Engine:** Strata q4_lite 0.1.85, 20 December 2026
- **Method:** load the model, ask for three short answers, then one answer to a prompt of 21,270 tokens. Each row is one load, in the order it was run.

| Load | Settings | RAM available, engine's reading (GiB) | Experts copied to RAM (GiB) | Number of experts on the card | Short answers (tokens/s) |
|---|---|---|---|---|---|
| 1 | Starting settings | 7.4 | 2.7 | 4,485 | 34 to 44 |
| 2 | Read files through the Windows cache | 7.3 | 3.0 | 3,946 | 50 to 70 |
| 3 | Keep less RAM back | 13.1 | 11.5 | 3,908 | 86 to 93 |
| 4 | 48K context | 14.1 | 9.7 | 4,775 | 86 to 97 |
| 5 | **Starting settings again** | 14.0 | 9.5 | 3,922 | 83 to 97 |
| 6 | Trim RAM first, starting settings | 17.8 | 12.7 | 4,552 | 57 to 60 |
| 7 | Trim RAM first, keep less back | about 21 | all of them | 4,675 | 86 to 96 |

Each row changes only what it names from the starting settings. "Trim RAM" means asking Windows to move other programs' memory out of RAM.

**Compare loads 1 and 5.** The settings are the same. Load 5 had fewer experts on the card and was still about twice as fast. The extra copy in RAM is the likely reason.

The long prompt also went faster: it was read at 826 tokens/s in load 1 and 1,373 in load 5.

## The trick: make Windows let go

I didn't close any programs between loads 1 and 5. Yet the RAM Windows showed as available, just before each load, went up:

| Before load | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Available (GiB) | 12.5 | 11.6 | 16.0 | 18.2 | 18.0 |

Load 2 used nearly all the RAM, down to 0.3 GiB. The likely reason for the rise is that this forced Windows to move idle programs' memory to the page file, its overflow space on the drive. Those programs didn't need it back, so the next loads had about 6 GiB more.

Windows doesn't do this early by itself. Programs keep hold of memory they used once, and Strata sees a full PC and takes less.

[`trim-ram.ps1`](../tools/router/trim-ram.ps1) asks for it on purpose. It tells Windows to take back the memory that every program is holding. Programs quickly fetch what they really use, and the rest can go to the drive. Load the model straight after, before it fills up again. The [router](../tools/router/README.md) can do both for you.

In daily use the script has freed 0.9 to 2.6 GiB at a time, starting from a PC with 17 to 23 GiB already available. On a full PC it freed more, as the next section shows.

## Does the script help on a full PC?

**Yes. Qwen4 went from about 60 to about 90 tokens/s on average.** On 1 January 2027, with Strata 0.2.48 and the same engine (0.1.85), I ran a dummy program that took RAM until about 7 GiB was available, then left it idle. I loaded the same model with and without the script, twice each way for each group of settings. Each load wrote three short answers.

| Strata settings for RAM kept back | Script | RAM available, engine's reading (GiB) | Short answers (tokens/s) |
|---|---|---|---|
| 7 and 4, the starting settings above | No | 4.0 and 3.3 | 46 to 81 |
| 7 and 4 | Yes | 11.0 and 11.4 | 87 to 102 |
| 3 and 1 | No | 3.0 and 2.8 | 46 to 64 |
| 3 and 1 | Yes | 11.4 and 11.8 | 88 to 99 |

- **RAM freed:** by Windows' reading, the script added 3.5 to 4 GiB straight away. The engine's readings in the table differ by more, probably because it takes them later, while it loads.
- **RAM left over:** without the script, Windows had less than 1 GiB free while the model ran. With it, 3.5 to 4.2 GiB stayed free.
- **Lower reserves didn't help a full PC by themselves.** The script did.

## A desktop job, before and after

A five-part desktop test, with jobs such as saving a file in Notepad and doing a sum in Calculator, went from 31.9 minutes to 8.4. It passed every check both times. **More RAM was not the only difference**, so this run can't show how much of the gain it caused:

| | Before | After |
|---|---|---|
| RAM available at load (different readings, so don't compare them exactly) | 6.4 GiB, from the engine | 22.6 GiB, then 23.5 after trimming, from Windows |
| Graphics memory used by other programs | 6.5 GiB | 2.3 GiB |
| Experts on the card | 3,182 | 4,346 |
| Strata settings for RAM kept back | 7 and 4 | 3 and 1 |
| Tokens the model wrote | 31,654 | 17,254 |

What it does show is how much a crowded PC can cost.

## What to do

1. **Free RAM before loading.** Close programs you don't need, check "Available" in Task Manager, then load the model. About 18 GiB there was fast here and 12 GiB was slow. In the script test, 10.4 to 11 GiB was fast when I loaded straight after running the script, so treat "Available" as a rough guide. I haven't found the minimum.
2. **Free graphics memory too.** Browsers, video players and screen recorders all use some.
3. **Let Strata use more RAM.** In the app, choose "Full performance" rather than "Leave room for my work".
4. **Only if you still need more, lower the reserves by hand.** I use the values below, but load 5 was just as fast without them. [Strata's documentation](https://github.com/Niko1221/Strata/blob/main/docs/DETAILS.md) warns against a small headroom on Windows: in its test, free RAM fell to 0.9 GiB during loading. Save your work first. Open your profile in `%APPDATA%\Strata\profiles`. Its `source_config` line gives the path of the run configuration file. Make a copy of that file, then add these lines inside its `"env": { }` section:

   ```json
   "STRATA_RAM_KEEP_GIB": "3",
   "STRATA_RESIDENT_HEADROOM_GIB": "1"
   ```

   In my starting settings `STRATA_RAM_KEEP_GIB` was 7 and `STRATA_RESIDENT_HEADROOM_GIB` was 4, which I had already lowered from the engine's own 8. If Windows becomes slow or programs close, put them back up. Then unload and load the model.
5. **Make Windows let go of RAM first.** Run [`trim-ram.ps1`](../tools/router/trim-ram.ps1), or let the [router](../tools/router/README.md) run it before it starts a profile. Read the warning on the router page first.

## What this doesn't show

- Each load in the first test was run once, and each in the script test twice, on one PC, with one model. Repeat loads could differ.
- Load 6 had plenty of RAM and was still slow. The cause is not known. It read files through the Windows cache, but so did load 2, and something else may have been using the PC.
- The amount of graphics memory used by other programs wasn't controlled, and it affects how many experts fit on the card.
- In the first test, the big gain between loads 1 and 5 came from Windows being short of RAM in load 2, not from the script. The script test compares loads with and without it, but I haven't shown that the script frees as much as load 2 did.
- The script test filled the RAM with a dummy program that sat idle. Real programs take back the memory they use, so the gain could be smaller.
- In load 7, "about 21" is an estimate from Windows' own reading, because the engine didn't log its figure.

To run a test like this on your own PC, use the [load test](../tools/load-test/README.md). Another version of Qwen4 also gained from [using more RAM](settings-tried.md#ram-the-engine-leaves-free).

The numbers for each answer are in [ram-test.csv](data/ram-test.csv) and [ram-script-test.csv](data/ram-script-test.csv).
