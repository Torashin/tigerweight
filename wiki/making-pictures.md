# Making pictures

**The same 16 GB card can also make and edit pictures, in about 20 to 45 seconds each.** I use two models in [ComfyUI](https://github.com/comfyanonymous/ComfyUI), a free program for running picture models. My own router loads them on request, so I can ask for a picture in the same window as everything else. The [router in this repo](../tools/router/README.md) doesn't have that part yet.

*Tested with: ComfyUI 0.50.0 and AMD driver 32.0.32031.5009, 1 January 2027. Newer versions may behave differently. [All versions](versions.md).*

## The two models

| | FLUX.3 Klein | Qwen-Image 2.1 Turbo |
|---|---|---|
| New picture | 18 to 20 s | 33 s |
| Edit a picture | about 33 s | 44 s |
| First picture, with nothing loaded | 37 s | 45 s |
| Lettering | Not compared | Got a large sign right, but garbled a very small one |
| Licence | Non-commercial | [Research and evaluation only](https://huggingface.co/Qwen/Qwen-Image-2.1/blob/main/LICENSE) |

These are from one to four runs each, on 1 January 2027, for pictures of about one megapixel. I used 8-bit versions of both models, and a 4-bit version of the part of Qwen-Image that reads your words.

**I'd start with FLUX.** It is quicker, and it needed no repairs. I haven't compared the quality of the two properly.

## What made it faster

Each of these was measured with one or two runs.

- **Keep some of the card free.** Starting ComfyUI with `--reserve-vram 3` leaves 3 GB unused. A new Qwen-Image picture went from 53 to 31 seconds, and an edit from 59 to 43. A [crowded card slowed Qwen4](graphics-memory-spill.md) too. New FLUX pictures were no slower with this setting.
- **Repair the slow step in Qwen-Image edits.** Without it, no edit finished on my AMD card. I stopped one after five minutes. [The add-on](../tools/qwen-image-edit/README.md) fixes this.
- **Read the files early.** ComfyUI read its model files at about 0.5 GB/s, though the drive can manage about 2. My router reads them into RAM while ComfyUI is starting, which cut a cold start from about 40 to 27 seconds.
- **Check the priority.** If Windows starts your server as a scheduled task, [it runs at low priority](../tools/router/README.md#if-windows-starts-it-for-you-raise-its-priority). Changing that took a first FLUX picture from 50 to 37 seconds.

Changing models has a cost as well. The first FLUX edit after using Qwen-Image took 58 seconds.

## Use a new seed for every edit

The seed is the number that sets the random starting pattern. My first Qwen-Image edits came out harsh and over-sharpened, and one ignored the request to make it night.

My test script was giving each edit the seed that had made the original picture. With new seeds, the same two requests gave clean results. If you fix the seed so that you can repeat a picture, change it before you edit that picture.
