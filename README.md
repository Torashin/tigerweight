# Tigerweight

**Make your gaming PC punch above its weights.**

A practical guide to running big AI models on a 16 GB graphics card, with ready-to-use tools and real test results.

In December 2026 I set out to run a 35-billion-parameter AI model on my gaming PC, well enough to use for coding and everyday jobs. It worked, but at first it was slow and I kept fixing the wrong things. The same model, with the same settings, could write at about 40 tokens per second or about 90. (A token is about three-quarters of a word.)

Most of the difference was memory. This project is what I'd have liked to read on day one.

## Where to go

| | What it is | Read it if |
|---|---|---|
| **[The guide](guide.md)** | Eight steps, in order. Only what you need to do | You want a big model running well |
| **[The wiki](wiki/README.md)** | Everything I learned: measurements, dead ends and faults | You want to know why, or something is going wrong |
| **[The tools](tools/README.md)** | What I built, what I changed and what I used | You want to use or check my setup |

## The short version

1. **Free up RAM and graphics memory before you load the model.** Nothing else I tried came close.
2. **Learn your normal speed.** If it drops to a quarter, the graphics card is probably overfull.
3. **Give the model a large context,** and tell both the engine and the app about it.
4. **Keep standing instructions short.** With an earlier version of Qwen4, "check everything" spoilt a long coding job.
5. **Test again after every update.** Updates undid one of my fixes without a word.

## How far to trust this

Everything was measured on one Windows 11 PC: an AMD Radeon RX 9060 XT (16 GB), a Ryzen 7 5700X3D and 32 GB of RAM. Many results come from one or two runs, and each page says how many. Treat the numbers as what happened here, not as a promise for your PC.

Results from other PCs are welcome as issues, above all when they disagree with mine. The [open questions](wiki/open-questions.md) are a good place to start.

This is a personal project, shared as it is, so support is limited. The code and text are under the [MIT licence](LICENSE). It isn't connected to Strata, to the makers of the models or to any other project it mentions.
