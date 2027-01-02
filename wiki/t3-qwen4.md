# Qwen4 in T3 Code on Windows with an RTX 5070 Ti

This field report covers Qwen4-35B-A3B with 131,072 tokens of context on a 16 GB RTX 5070 Ti. The [original measurements](https://github.com/Torashin/tigerweight/issues/1) cover three engine configurations and a long recall test. The steps below describe the later T3 setup.

[jkind9](https://github.com/jkind9) ran these tests and wrote this page. I can't repeat them on my AMD card. They were published on 31 December 2026 and 1 January 2027, and newer versions may behave differently ([all versions](versions.md)). Two things to know first:

- **[Basalt](https://github.com/jesdga95/basalt) is a different engine from Strata**, which [the guide](../guide.md) uses. It is built for newer NVIDIA cards. Its own page explains how to install it.
- **[The router can now start Basalt](../tools/router/README.md#basalt-on-windows).** It serves one pack per router. Strata remains the default.

## What worked from the guide

The following notes are from jkind9. I used one PC with driver 610.88, a Ryzen 9 9950X and 61.6 GiB of usable RAM. The setup log records about 72 minutes to install and compare the engines, 12 minutes for T3 and the first router tests, and 16 minutes for tools and native routing. That leaves out the wait for the GPU, later troubleshooting and the long benchmarks.

- **Steps 1 to 3.** The driver was new enough. Strata 0.2.48 downloaded its NVIDIA engine. I used its Windows control program and Compact pack. I didn't test the welcome screens, IQ3_S or the RAM clearing script. I left automatic RAM trimming off. The desktop and a second GPU job could still change how much of the model fit.
- **Step 4.** Measure speed with the same prompts. At 16K, Compact with MTP 4 and INT8 cache gave 208 tokens/s. Basalt STQ v4 with DFlash 2 and NVFP4 cache gave 448. The packs and settings differ. That result led me to try Basalt at 128K. Check the startup log too. Asking for Q4 cache on this Compact setup still gave INT8.
- **Steps 5 and 6.** Codex 0.171.0 worked with the local model ID, Responses API and no key. I used a separate home to keep my usual provider. I set the server and Codex to 131,072 tokens. The local launcher had defaulted to 16,384. I set the summary threshold to 98,304 to leave room for tools and an answer. A synthetic recall check recovered all three build numbers, including a correction, from 118,039 input tokens.
- **Steps 7 and 8.** Check the actual tool calls. A plausible answer alone was a poor test. The Windows Store shell sometimes failed with `CreateProcessAsUserW` error 5 even with the unelevated sandbox. I could run isolated Python calculations. I did not resolve shell access in that test.

## Build Basalt and download the pack

The Windows 0.12.0 release worked with the NVFP4 pack. With this STQ v4 file it returned HTTP 503 and said `blk.17.attn_gate.weight` was missing. The file hash was correct. Building [this revision](https://github.com/jesdga95/basalt/tree/7cf66b35bbda9d314fbd96f0c0b7d3ad706ed36f) fixed it.

I used Visual Studio 2022 with the C++ tools (MSVC 14.44), CMake 4.3, Ninja, uv, Python 3.12 and CUDA Toolkit 13.0.2. I kept a private toolkit to avoid changing the system installation. The commands below assume `CUDA_PATH` points to that toolkit and Git is installed. Open an x64 Developer PowerShell. The example uses `C:\AI`. Architecture 120 is for this card. See [Basalt's build notes](https://github.com/jesdga95/basalt/blob/7cf66b35bbda9d314fbd96f0c0b7d3ad706ed36f/docs/building.md) for other cards.

```powershell
New-Item -ItemType Directory -Force C:\AI
Set-Location C:\AI
git clone https://github.com/jesdga95/basalt.git
Set-Location basalt
git checkout 7cf66b35bbda9d314fbd96f0c0b7d3ad706ed36f
$env:CUDACXX = "$env:CUDA_PATH\bin\nvcc.exe"
$env:Path = "$env:CUDA_PATH\bin;$env:CUDA_PATH\bin\x64;$env:Path"
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DBASALT_MODELS=qwen4exp -DCMAKE_CUDA_ARCHITECTURES=120 "-DCUDAToolkit_ROOT=$env:CUDA_PATH" "-DCMAKE_CUDA_COMPILER=$env:CUDACXX" -DBUILD_TESTING=OFF
cmake --build build --target basalt python_env --parallel 8
.\bin\basalt.exe doctor
```

Keep the build folder and `.venv`. If the executable only works in the developer shell, check that the router can find `cublas64_13.dll` and `cublasLt64_13.dll`. I linked the toolkit copies into Basalt's `bin` folder. You can also start the router in the same shell.

Download [the community 16 GB v4 pack](https://huggingface.co/florian862-art/Qwen4-35B-A3B-STQ-Basalt/tree/3850b583c02f510ce95287f173c82180a672f77d). **DFlash 2 is inside the pack.** Select it with `--drafter dflash2 --spec 8`. Windows of 6, 8 and 12 came within 0.4% of each other in one 16K retest.

```powershell
$pack = 'Qwen4-35B-A3B-STQ-3.000bpw-16GB-v4.basalt'
uv tool run --from huggingface-hub hf download florian862-art/Qwen4-35B-A3B-STQ-Basalt $pack --revision 3850b583c02f510ce95287f173c82180a672f77d --local-dir C:\AI\models
Get-FileHash "C:\AI\models\$pack" -Algorithm SHA256
```

The SHA-256 was `e9ee4b8b4a5d6c8fdcc0f23643ca1e47a4faba07a22d8553bb58211bff5b19b0`. Follow [the router steps](../tools/router/README.md#basalt-on-windows). The example reads the embedding table from SSD. This freed about 9.6 GiB of RAM in the 64K test. Dynamic vision borrows GPU memory when an image arrives.

## Give Qwen its own Codex profile

1. Add a Codex provider instance in T3. Set its `homePath` to a separate Codex home and give it a recognisable name such as **Qwen4 Local 128K**. Put the model catalogue and MCP servers in that home so other providers keep their settings.
2. In that home's `config.toml`, point `model_catalog_json` at the absolute path of the custom catalogue. Set `model = "qwen4"`, `model_context_window = 131072` and `model_reasoning_effort = "low"`. Use the router's loopback URL (`http://127.0.0.1:8094/v1` here) with `wire_api = "responses"` in the model provider section.
3. Save the following example as `qwen4.models.json` in that home. It uses the fields from the local catalogue with shorter instructions. An empty `supported_reasoning_levels` array left the T3 picker empty. This Qwen4 pack maps medium to high.

```json
{
  "models": [
    {
      "slug": "qwen4",
      "display_name": "Qwen4 Local 128K",
      "base_instructions": "Follow AGENTS.md. Call the listed tools directly. Stop if the user takes over the desktop. Release control before waiting. Report failed checks.",
      "default_reasoning_level": "low",
      "supported_reasoning_levels": [
        {
          "effort": "none",
          "description": "Answer without a thinking block."
        },
        {
          "effort": "low",
          "description": "Brief reasoning for routine tasks."
        },
        {
          "effort": "high",
          "description": "More reasoning for complex tasks."
        },
        {
          "effort": "xhigh",
          "description": "Highest Qwen4 reasoning effort."
        }
      ],
      "shell_type": "unified_exec",
      "visibility": "list",
      "supported_in_api": true,
      "priority": 0,
      "support_verbosity": false,
      "truncation_policy": {
        "mode": "tokens",
        "limit": 10000
      },
      "experimental_supported_tools": [],
      "context_window": 131072,
      "input_modalities": [
        "text",
        "image"
      ],
      "supports_search_tool": false
    }
  ]
}
```

Example `config.toml` for a separate home at `C:\AI\CodexHome`:

```toml
model = "qwen4"
model_provider = "basalt"
model_catalog_json = 'C:\AI\CodexHome\qwen4.models.json'
model_reasoning_effort = "low"
model_context_window = 131072
model_auto_compact_token_limit = 98304
approval_policy = "on-request"
sandbox_mode = "workspace-write"

[model_providers.basalt]
name = "Tigerweight / Basalt"
base_url = "http://127.0.0.1:8094/v1"
wire_api = "responses"
requires_openai_auth = false
supports_websockets = false
```

Start a fresh Qwen session. To diagnose a missing choice, check Codex app-server's `model/list` before testing inference. It listed all four levels here. A local HTTP probe confirmed the corresponding outgoing `reasoning.effort` values.

## Check tools on the first turn

I kept the four MCP servers in Qwen's Codex home. T3's shared list would have exposed them to other providers. I disabled cloud apps, plugins and the automatic skills list in that profile. Only use those settings if you can do without the omitted tools.

- DuckDuckGo MCP Server 0.8.0 handled search and page text. Search terms leave the PC.
- Playwright MCP 0.0.88 used isolated headless Edge. I disabled file upload, drop and unsafe code execution.
- Windows-MCP used the 15 desktop tools in the linked allowlist with balanced control and approval prompts.
- MCP Run Python 0.0.22 ran Pyodide. I prepared its Deno dependencies once with network access, then used `--cached-only --no-prompt` and read access to its local `node_modules`. This setup cannot edit the workspace.

For servers needed immediately, set `required = true` and `startup_readiness = "catalog"` in each server section. Before this change only two servers sometimes appeared on turn one. A failed required server can block startup. Direct listings used 17,362 input tokens on the first test call. On-demand discovery used fewer tokens but produced placeholder shell commands in this trial.

In one Codex turn with explicit approvals, Qwen ran a calculation in network-disabled Pyodide, read the Windows display inventory, searched the public web with DuckDuckGo and opened a page in isolated Edge through Playwright. A separate image test read a header correctly. Preparing the Python server's Deno dependency cache once reduced observed startup from 4.9 to 2.8 seconds in two individual probes.

To check for missing tools, set `$env:CODEX_HOME` to the Qwen folder in PowerShell. Run `codex mcp list`. Then ask for a calculation, display inventory, public search and the title of example.com. Check which tools ran. A non-interactive session can deny tools that require approval. The four-call test approved just those four calls.

For the Python server, run the following from the installed package's `mcp_run_python\deno` directory with Deno on your path. The first command downloads dependencies. Use the second command as the server command with that same working directory.

```powershell
deno run --allow-net --allow-read=./node_modules --allow-write=./node_modules --node-modules-dir=auto src/main.ts noop
deno run --cached-only --no-prompt --allow-read=./node_modules --node-modules-dir=auto src/main.ts stdio --return-mode=xml
```

### Test mouse control separately

Use the [upstream fixes](desktop-and-browser.md#if-the-mouse-wont-move) for Windows-MCP. Keep the [desktop allowlist and approval prompts](desktop-and-browser.md). Windows-MCP 0.9.1 sometimes returned `CONTROL_PREEMPTED` just after Allow, with `state: ai` and `executed_steps: 0`. Repeating Move failed again. A local workaround waited one second before taking newly available control and released stale AI ownership on that error. Keep takeover protection enabled. Stop on interruption and ask before resuming. Never replay a blocked click automatically.

For a smoke test, record the cursor position in physical pixels, move 36 pixels, take a screenshot, wait five seconds, move back and release control. On a 4K display at 150% scaling, both positions matched exactly. This tested MCP directly. A full Qwen mouse task through T3's approval prompts remains unverified. I compared the upstream changes with the local workaround. I did not run the patched Windows-MCP on this PC.

## Separate server readiness from GPU use

A local modification to [Tigerweight](../tools/router/README.md) at base `62d964f8` launched Basalt `7cf66b35bbda` directly. This experiment used one STQ v4 pack per instance, NVFP4 KV, DFlash2 window 8, direct SSD reads and dynamic vision. The earlier 128K throughput measurements used a Python adapter. The comparison below uses the native backend.

### What went wrong and how to check it

- **Port in use.** Starting a second engine on 8080 failed. A 64K listener could also look ready to a 128K client. Check the engine's `/health` before reuse. The router refuses a different service, alias or context. Tests use fake replies for all three mismatches.
- **Startup 503.** With Basalt stopped, the first request could reach HTTP before the engine finished starting. The router now retries a 503 while starting its own process. A test returns connection refused, then 503, then a valid reply. A 503 from an existing listener still fails. Check the log for pack errors.
- **Idle server.** The early standalone launcher waited for loaded weights. A lazy server could wait forever for its first request. The router accepts a matching listener with `loaded: false`. It uses `/v1/load` and `/v1/unload` for explicit control. A test checks for a failed load even when the POST returns 200.
- **Wrong memory figures.** The Windows sampler only looked for Strata processes. Run `/status` after a Basalt reply. In Basalt mode the sampler now counts processes named `basalt`. It can include a second Basalt instance. The numbers can lag a recent unload by one sample. Check `loaded` for residency.
- **Interrupted replies.** Another GPU job stopped the engine during generation. A retry with the GPU free completed. Low Windows commit headroom also prevented parking conversations in RAM. Check other jobs and Windows' committed memory before changing model settings.

### Checks on the RTX 5070 Ti

With this branch on separate loopback ports, the first Chat Completions request started Basalt and returned 42 for six times seven. The engine reported 131,072 tokens. With a 15-second idle setting, one check at 19 seconds was too early. In a repeat run the client saw `loaded: false` after 17.2 seconds. `/reload` took 19.9 seconds. `/unload` released the weights and `/status` reported none. The earlier setup also logged automatic unload at 600 seconds.

The measurements below used the earlier native implementation. The original Python adapter was removed and is no longer available. Its replacement checks Basalt directly. The branch tests did not repeat the long benchmark, a full T3 desktop task, Strata on hardware, AMD, automatic spill reload or cache rewarming.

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
