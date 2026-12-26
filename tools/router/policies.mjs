// Opt-in request policies for the router. Every policy is off unless its environment flag is "1".
//   ROUTER_POLICY_NO_SWITCH_AUX=1      title and compaction requests are served by the model already loaded
//   ROUTER_POLICY_LOOP_BREAKER=1       append a developer note after 3 identical calls with identical results
//     ROUTER_LOOP_THRESHOLD=3          run length that triggers the note
//     ROUTER_LOOP_NO_TOOLS_AT=0        run length at which tool_choice becomes "none" (0 = never)
//   ROUTER_POLICY_THINKING_BUDGET=1    smaller thinking and output caps for post-tool and compaction requests
//     ROUTER_THINK_AFTER_TOOL=800            reasoning_budget_tokens when the request follows a tool output (0 = leave)
//     ROUTER_THINK_AFTER_TOOL_EFFORT=        reasoning.effort for the same requests (empty = leave)
//     ROUTER_MAX_OUTPUT_AFTER_TOOL=0         max_output_tokens for the same requests (0 = leave)
//     ROUTER_COMPACTION_EFFORT=none          reasoning.effort for compaction requests (empty = leave)
//     ROUTER_COMPACTION_MAX_OUTPUT=1200      max_output_tokens for compaction requests (0 = leave)
//   ROUTER_POLICY_TIDY_SCREEN=1        shorten Windows-MCP Snapshot and Screenshot results in the history
//   ROUTER_THINK_AFTER_DESKTOP=0       reasoning_budget_tokens when the request follows a Windows-MCP result (0 = leave).
//                                      A cap, unlike reasoning.effort=none, leaves the prompt and so Strata's cache alone.
import { classifyRequest } from './request-kind.mjs';
import { detectLoop, developerMessage, loopNote } from './loop-breaker.mjs';
import { followsDesktopOutput, tidyScreenResults } from './snapshot-tidy.mjs';
import { applyThinkingPolicy, followsToolOutput, lowerCap } from './thinking-budget.mjs';

const flag = value => value === '1';
const whole = (value, fallback) => {
  const n = Number(value ?? fallback);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
};

export function loadPolicyConfig(env = process.env) {
  const cfg = {
    noSwitchAux: flag(env.ROUTER_POLICY_NO_SWITCH_AUX),
    loopBreaker: flag(env.ROUTER_POLICY_LOOP_BREAKER),
    loopThreshold: Math.max(2, whole(env.ROUTER_LOOP_THRESHOLD, 3)),
    loopNoToolsAt: whole(env.ROUTER_LOOP_NO_TOOLS_AT, 0),
    thinking: flag(env.ROUTER_POLICY_THINKING_BUDGET),
    tidyScreen: flag(env.ROUTER_POLICY_TIDY_SCREEN),
    afterToolBudget: whole(env.ROUTER_THINK_AFTER_TOOL, 800),
    afterToolEffort: env.ROUTER_THINK_AFTER_TOOL_EFFORT ?? '',
    afterToolMaxOutput: whole(env.ROUTER_MAX_OUTPUT_AFTER_TOOL, 0),
    compactionEffort: env.ROUTER_COMPACTION_EFFORT ?? 'none',
    compactionMaxOutput: whole(env.ROUTER_COMPACTION_MAX_OUTPUT, 1200),
    afterDesktopBudget: whole(env.ROUTER_THINK_AFTER_DESKTOP, 0),
  };
  cfg.enabled = cfg.noSwitchAux || cfg.loopBreaker || cfg.thinking || cfg.tidyScreen || cfg.afterDesktopBudget > 0;
  return cfg;
}

// payload: parsed request body; headers: Node's lowercased request headers; ctx.activeModel: id of the loaded
// model, or null. Returns { payload, kind, actions } where `payload` is a modified copy only if actions is non-empty.
export function applyPolicies(payload, headers, cfg, ctx = {}) {
  const info = classifyRequest(headers, payload);
  const actions = [];
  const next = structuredClone(payload);
  const afterTool = followsToolOutput(next.input);

  if (cfg.noSwitchAux && (info.kind === 'title' || info.kind === 'compaction')
    && ctx.activeModel && next.model !== ctx.activeModel) {
    actions.push(`no-switch ${info.kind} request: model ${next.model} -> ${ctx.activeModel}`);
    next.model = ctx.activeModel;
  }

  if (cfg.loopBreaker && info.kind === 'turn' && Array.isArray(next.input)) {
    const loop = detectLoop(next.input, cfg.loopThreshold);
    if (loop) {
      next.input.push(developerMessage(loopNote(loop)));
      actions.push(`loop-breaker note: ${loop.name} x${loop.count}`);
      if (cfg.loopNoToolsAt && loop.count >= cfg.loopNoToolsAt) {
        next.tool_choice = 'none';
        actions.push('loop-breaker tool_choice=none');
      }
    }
  }

  if (cfg.tidyScreen) {
    const n = tidyScreenResults(next.input);
    if (n) actions.push(`tidy-screen: ${n} results`);
  }

  if (cfg.thinking) {
    const changes = applyThinkingPolicy(next, info.kind, cfg, afterTool);
    if (changes.length) actions.push(`thinking ${info.kind}: ${changes.join(' ')}`);
  }

  if (cfg.afterDesktopBudget && info.kind === 'turn' && followsDesktopOutput(next.input)) {
    next.reasoning_budget_tokens = lowerCap(next.reasoning_budget_tokens, cfg.afterDesktopBudget);
    actions.push(`desktop thinking cap: reasoning_budget_tokens=${next.reasoning_budget_tokens}`);
  }

  return { payload: actions.length ? next : payload, kind: info.kind, threadId: info.threadId, actions };
}
