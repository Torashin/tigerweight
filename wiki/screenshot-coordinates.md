# Clicks that miss

**If a local model sees the screen correctly but clicks in the wrong place, check whether it sees the same size of picture that your desktop tool sent.** Here it didn't, and clicks landed at about a third of the right distance from the top-left corner.

*Tested with: Strata 0.2.35 with engine 0.1.85, Codex 0.177.4 and Windows-MCP 0.9.1, 21 December 2026. Newer versions may behave differently. [All versions](versions.md).*

## Why it happens

A desktop tool usually shrinks a screenshot before sending it, then tells the model how to convert a position in the picture to a position on the screen.

The model's picture reader may then shrink the picture *again* to fit its own limit. Nobody tells the model about that second step. It reads the position correctly in the small picture, applies the conversion for the bigger one, and misses.

It's like reading a map that was photocopied at a smaller size while still using the scale printed for the original.

## What happened

The setup was a 3840x2160 screen, the Windows-MCP desktop tool, and Qwen4 35B in Strata with its picture reader on the processor.

| Step | Picture size | What the model was told |
|---|---|---|
| The screen | 3840x2160 | |
| Windows-MCP sent | 1920x1080 | "multiply by 2.0" |
| The model saw | 736x384, with the screen filling 683x384 and black bars at the sides | Nothing |

The correct conversion was to take off the 26-pixel black bar, then multiply by about 5.6. A target 3,000 pixels across the screen would appear about 560 pixels across the small picture. Multiplied by 2.0, that gives a click at about 1,120.

## How to check yours

1. Find the size of the picture your desktop tool sends. Windows-MCP states it with each screenshot.
2. Find the picture reader's token limit, and the size of the square that each token covers. In Strata the limit is `max_tokens` in the `vision` section.
3. Divide the picture's width and height by the square size, round up, and multiply the two. If the result is more than the limit, the picture will be shrunk again.

Here, 1920x1080 needed 60 x 34 = 2,040 tokens, and the limit was 300.

## The fix

Make the picture your tool sends small enough for the picture reader's limit, so the second shrink never happens. This picture reader spends one token on each 32x32 pixel square. A 1024x576 picture is 32 squares by 18, which is exactly 576 tokens.

1. In the settings for the Windows-MCP server, set the environment variable `WINDOWS_MCP_MAX_IMAGE_SIZE` to `1024x576`.
2. Find your Strata run configuration: open your profile in `%APPDATA%\Strata\profiles` and look at its `source_config` line. In that file's `vision` section, set `max_tokens` to `576`. It was 300.
3. Restart both.

The model now sees the picture that Windows-MCP describes, and the "multiply by 3.75" note is right.

For another setup, choose a picture size with the same shape as your screen, where the width and height both divide exactly by the square size. Set the token limit to the number of squares.

## How well it was tested

The test had three parts: click the green triangle among six shapes, read an unlabelled bar chart, and read a clock face.

- **Before:** two clicks missed before one hit.
- **After:** the first click was aimed inside the triangle, within 65 screen pixels of the click that later worked. A full-screen overlay from another program swallowed it, and the second click worked. Some later clicks on the browser's address bar still missed.

Both runs passed every check, because the model kept trying until it hit. The second run was slower overall, 318 seconds against 199. It included loading the model, so the times can't be compared.

That is one run before and one after. The size mismatch itself is simple arithmetic, so the same check should work for other tools and models, but I haven't tried any.
