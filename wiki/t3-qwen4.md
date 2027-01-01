# Qwen4 in T3 Code on Windows with an RTX 5070 Ti

This field report covers Qwen4-35B-A3B with 131,072 tokens of context on a 16 GB RTX 5070 Ti. The [original measurements](https://github.com/Torashin/tigerweight/issues/1) cover three engine configurations and a long recall test. The steps below describe the later T3 setup.

[jkind9](https://github.com/jkind9) ran these tests and wrote this page. I can't repeat them on my AMD card. Two things to know first:

- **[Basalt](https://github.com/jesdga95/basalt) is a different engine from Strata**, which [the guide](../guide.md) uses. It is built for newer NVIDIA cards. Its own page explains how to install it.
- **The router in this repo can't start Basalt by itself.** It worked in the first tests through an adapter. The later tests used a modified router. Neither is published here. The advice on profiles, tools and mouse control doesn't depend on it.

## Give Qwen its own Codex profile

1. Add a Codex provider instance in T3. Set its `homePath` to a separate Codex home and give it a recognisable name such as **Qwen4 Local 128K**. Put the model catalogue and MCP servers in that home so other providers keep their settings.
2. In that home's `config.toml`, point `model_catalog_json` at the absolute path of the custom catalogue. Set `model = "qwen4"`, `model_context_window = 131072` and `model_reasoning_effort = "low"`. Use the router's loopback URL (`http://127.0.0.1:8094/v1` here) with `wire_api = "responses"` in the model provider section.
3. In the existing Qwen model entry, set the following fields. An empty `supported_reasoning_levels` array left the T3 picker empty. This Qwen4 pack maps medium to high.

```json
{
  "default_reasoning_level": "low",
  "supported_reasoning_levels": [
    {"effort": "none", "description": "Skip thinking"},
    {"effort": "low", "description": "Brief reasoning"},
    {"effort": "high", "description": "More reasoning"},
    {"effort": "xhigh", "description": "Highest reasoning effort"}
  ]
}
```

Start a fresh Qwen session. To diagnose a missing choice, check Codex app-server's `model/list` before testing inference. It listed all four levels here. A local HTTP probe confirmed the corresponding outgoing `reasoning.effort` values.

## Check tools on the first turn

For servers needed immediately, set `required = true` and `startup_readiness = "catalog"` in each server section. A failed required server can block startup. Direct listings used 17,362 input tokens on the first test call. On-demand discovery used fewer tokens but produced placeholder shell commands in this trial.

In one Codex turn with explicit approvals, Qwen ran a calculation in network-disabled Pyodide, read the Windows display inventory, searched the public web with DuckDuckGo and opened a page in isolated Edge through Playwright. A separate image test read a header correctly. Preparing the Python server's Deno dependency cache once reduced observed startup from 4.9 to 2.8 seconds in two individual probes.

### Test mouse control separately

Keep the [desktop allowlist and approval prompts](desktop-and-browser.md). Windows-MCP 0.9.1 sometimes returned `CONTROL_PREEMPTED` just after Allow, with `state: ai` and `executed_steps: 0`. Repeating Move failed again. A local workaround waited one second before taking newly available control and released stale AI ownership on that error. Keep takeover protection enabled. Stop on interruption and ask before resuming. Never replay a blocked click automatically.

For a smoke test, record the cursor position in physical pixels, move 36 pixels, take a screenshot, wait five seconds, move back and release control. On a 4K display at 150% scaling, both positions matched exactly. This tested MCP directly. A full Qwen mouse task through T3's approval prompts remains unverified.

## Separate server readiness from GPU use

A local modification to [Tigerweight](../tools/router/README.md) at base `62d964f8` launched Basalt `7cf66b35bbda` directly. This experiment used one STQ v4 pack per instance, NVFP4 KV, DFlash2 window 8, direct SSD reads and dynamic vision. The earlier 128K throughput measurements used a Python adapter. The comparison below uses the native backend.

Recommendations for a native backend:

- Make the executable, pack, context and launch arguments optional as a group so existing Strata profiles keep working. Live switching to Strata was not tested.
- Before reusing a listener, verify service, model and context. Allow bounded retries for HTTP 503 while a router-launched process starts.
- Use `--lazy --idle-unload 600` and the native `/v1/load` and `/v1/unload` endpoints. Report residency from the `loaded` field of `/health`. The API can stay up after the weights leave GPU memory.
- Test manual unload independently of idle expiry. In one native run, `/unload` took 0.8 seconds and `/status` reported no resident model. Run benchmarks without competing GPU jobs and report cold starts separately.

### Measuring the native router at 128K

Both paths used the same warm Basalt process and the same weight placement (6.9 GB of experts in RAM). The client sent streaming `/v1/chat/completions` requests to Basalt on port 8080 first, then to Tigerweight on 8094. The router used the local native backend described above. A preliminary unload and reload changed automatic placement from 6.7 to 7.1 GB, so those trials are excluded.

Each path ran six numbered pairs of prompts about diagnosing a slow database query and implementing a Python LRU cache with expiry and tests. We repeated the pairs after prepending a synthetic task log to exercise about 90% of the 131,072-token window. One warm-up per workload and path was excluded. Requests used one stream at a time, temperature 0, seed 42 and thinking off. All 48 timed requests generated 256 tokens with zero cached input tokens.

| Input tokens | Path | Prose tok/s | Python tok/s | Mixed tok/s | First text (ms) | Total (ms) | Outside engine (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 56–65 | Direct | 364.4 | 425.9 | 392.7 | 107.7 | 739.8 | 23.5 |
| 56–65 | Tigerweight | 345.6 | 526.8 | 417.4 | 101.5 | 707.8 | 11.7 |
| 118,027–118,036 | Direct | 283.7 | 423.9 | 339.9 | 11906.1 | 12671.0 | 34.1 |
| 118,027–118,036 | Tigerweight | 283.1 | 419.6 | 338.1 | 11880.6 | 12650.2 | 20.0 |

Mixed decode speed is the harmonic mean of all 12 rates per row. Each task column uses six rates. Each rate uses 255 tokens divided by the time from first to last visible text chunk. First text and total time are client medians. Total time includes reading the stream to completion. Streaming chunks can contain multiple tokens.

Outside engine is the median of client elapsed time minus Basalt’s logged total for each request. This includes client processing, transport and timing differences. It cannot isolate router overhead.

**Near 118K input tokens, the routed rate was 0.5% lower and median completion time was 21 ms shorter.** Basalt’s own decode rates were also close (333.9 direct and 332.9 routed). There was no clear slowdown in this run. The short-input mix was 6.3% faster through Tigerweight, driven by the Python samples while prose slowed down.

Keep the router for its lifecycle controls. The short-input gain is weak evidence for a speedup. The direct block ran first throughout, and none of the 24 matched output pairs were byte-identical despite the fixed seed. Different completions can change speculative decoding speed. This test covers warm Chat Completions requests. It does not measure cold starts, Codex tool use or the Responses API.
