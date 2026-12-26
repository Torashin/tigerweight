# State-file experiment

**This didn't help.** One long coding job took 68 minutes with it and 27 without, for the same score. It is here for anyone who wants to try a different version.

Goal: the agent keeps `.agent/STATE.md` in the workspace, and Codex re-adds it to the context after every compaction, so memory does not depend on the summary alone. User messages are also logged word for word in `.agent/REQUESTS.log`.

## Files

| file | use |
|---|---|
| `workspace/AGENTS.md` | 150-token instruction block: what STATE.md is, its 10-line format, when to update it |
| `hooks.json` | four command hooks (`{{KIT}}` is replaced by this folder) |
| `state-hook.cjs` | the hook program; tests in `state-hook.test.mjs` |
| `compact-prompt.md` | short fixed-form compaction prompt, usable on its own |

## What was verified (Codex 0.177.4, mock server, no model)

- Hook events in the binary: `PreToolUse`, `PermissionRequest`, `PostToolUse`, `PreCompact`, `PostCompact`, `SessionStart`, `SessionEnd`, `UserPromptSubmit`, `SubagentStart`, `SubagentStop`, `Stop`, `Interrupt`, `PreModelRequest`, `PostModelRequest`. Feature `hooks` is on.
- `PostCompact` and `PreCompact` output has only `systemMessage`, no `additionalContext`. They cannot add context. `SessionStart` can, and Codex fires it again after a compaction with `source: "compact"` (values: startup, resume, clear, compact, fork). The kit uses that.
- `additionalContext` arrives as a `developer` message. After a compaction the old copy is gone and the hook's fresh copy sits after the summary.
- `Stop` with `{"decision":"block","reason":...}` sends the model back with the reason; `stop_hook_active` is true on that second pass, so the hook blocks once.
- A hook runs only if trusted. Hooks from `hooks.json` or `-c` start as `untrusted` and `codex exec` skips them silently. Trust is `hooks.state.<key>.trusted_hash`; `hooks/list` on `codex app-server` returns the key and hash. The runner does this itself.
- The test `test/hooks.test.mjs` runs the real `codex` against a mock server and checks all of the above.

## Switch it on in an eval run

Baseline and treatment differ only in the extra flags:

```
node tools/agent-tests/run.mjs --model <id> --scenario long-research --out results/long-research-base.json

node tools/agent-tests/run.mjs --model <id> --scenario long-research --out results/long-research-state.json \
  --hooks tools/agent-tests/examples/state-file/hooks.json \
  --workspace-files tools/agent-tests/examples/state-file/workspace
```

- `--hooks FILE` adds `-c hooks.<Event>=[...]` for each event plus the matching `-c hooks.state=...` trust entry. It starts `codex app-server` once, with a throwaway `CODEX_HOME` (`~/.codex-eval-hooktrust`), not the live profile.
- `--workspace-files DIR` copies the folder into the fresh workspace before turn 1 (puts `AGENTS.md` there; the calibration verified Codex reads it).
- Arms to compare: base; instructions only (`--workspace-files` alone); hooks only; both; both plus `--override 'experimental_compact_prompt_file="C:/.../tools/agent-tests/examples/state-file/compact-prompt.md"'`.
- Instruction text without a file: `--override 'developer_instructions="<text of workspace/AGENTS.md>"'`.
- Read: `scores.probeTrend`, `metrics.tools.rereadAcrossCompaction`, final checks for stale constraints. Tune with env vars on the runner process: `STATE_HOOK_MIN_TOOLS` (default 8, tool calls before the Stop hook demands an update), `STATE_HOOK_STATE_CHARS` (default 3200, about 800 tokens).

## Not verified

- The scenarios' own graders may count `.agent/` files (a `shell-files` listing); use the long scenarios first.
