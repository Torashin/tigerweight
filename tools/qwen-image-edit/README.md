# Quicker Qwen-Image edits on AMD

A small add-on for [ComfyUI](https://github.com/comfyanonymous/ComfyUI). On my AMD card, edits with Qwen-Image 2.1 Turbo never finished without it. With it, they take about 45 seconds.

It makes two changes:

1. **Cutting the picture into tiles.** The model first cuts your picture into small squares. ComfyUI does this with a kind of calculation that my card's driver runs very slowly: 16 seconds for one picture. The add-on does the same sum another way. The model's reading of the picture differed by 0.003%.
2. **Reading the picture once.** ComfyUI reads it a second time for the negative prompt, which the Turbo version ignores. The add-on has a node that reuses the first reading.

## Use it

1. Copy [`qwen_image_edit_speed.py`](qwen_image_edit_speed.py) into `ComfyUI/custom_nodes`, then restart ComfyUI. The first change now works by itself.
2. Open ComfyUI's own template, "Qwen Image 2.1 Turbo: Image edit". Inside its subgraph, replace the node "Text Encode Qwen Image 2.1" with "Text Encode Qwen Image 2.1 (Turbo, cfg 1 only)", and connect it in the same way.
3. Start ComfyUI with `--reserve-vram 3`. This isn't part of the add-on, but it [made my edits quicker too](../../wiki/making-pictures.md#what-made-it-faster).

**Use the new node only with the Turbo version and `cfg` at 1.** With any other setting the negative prompt matters, and this node ignores it.

To undo it, delete the file and put the original node back.

## How far it was tested

I tested it on an RX 9060 XT 16 GB with ComfyUI 0.50.0 on Windows on 1 January 2027, and only a handful of edits. I ran the workflow through ComfyUI's API, so I haven't tried step 2 in its window. NVIDIA cards may not have the slow step at all. The add-on changes part of ComfyUI while it runs, so an update could break it. If edits fail after one, remove the add-on first.
