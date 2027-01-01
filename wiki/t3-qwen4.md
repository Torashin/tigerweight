# Qwen4 in T3 Code on Windows with an RTX 5070 Ti

This field report covers Qwen4-35B-A3B with 131,072 tokens of context on a 16 GB RTX 5070 Ti. The [original measurements](https://github.com/Torashin/tigerweight/issues/1) cover three engine configurations and a long recall test. The steps below describe the later T3 setup.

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

A local modification to [Tigerweight](../tools/router/README.md) at base `62d964f8` launched Basalt `7cf66b35bbda` directly. This experiment used one STQ v4 pack per instance, NVFP4 KV, DFlash2 window 8, direct SSD reads and dynamic vision. The earlier 128K throughput measurements used a Python adapter. There is no measured speedup for removing it.

Recommendations for a native backend:

- Make the executable, pack, context and launch arguments optional as a group so existing Strata profiles keep working. Live switching to Strata was not tested.
- Before reusing a listener, verify service, model and context. Allow bounded retries for HTTP 503 while a router-launched process starts.
- Use `--lazy --idle-unload 600` and the native `/v1/load` and `/v1/unload` endpoints. Report residency from the `loaded` field of `/health`. The API can stay up after the weights leave GPU memory.
- Test manual unload independently of idle expiry. In one native run, `/unload` took 0.8 seconds and `/status` reported no resident model. Run benchmarks without competing GPU jobs and report cold starts separately.
