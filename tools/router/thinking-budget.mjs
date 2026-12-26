// Thinking and output caps by request kind, using fields Strata's /v1/responses reads (read from its source, not run):
// top-level `reasoning_budget_tokens` (thinking is closed after that many tokens), `reasoning.effort` ("none" turns
// thinking off for every model family) and `max_output_tokens`.

const OUTPUT_TYPES = new Set(['function_call_output', 'custom_tool_call_output', 'local_shell_call_output', 'mcp_call_output', 'tool_search_output']);

export function followsToolOutput(input) {
  return Array.isArray(input) && OUTPUT_TYPES.has(input.at(-1)?.type);
}

export function lowerCap(current, wanted) {
  return Number.isInteger(current) && current > 0 && current <= wanted ? current : wanted;
}

// Returns a list of changes made to `payload` in place; empty when nothing applies.
// afterTool is computed by the caller before any note is appended to the input.
export function applyThinkingPolicy(payload, kind, cfg, afterTool = followsToolOutput(payload.input)) {
  const changes = [];
  if (kind === 'compaction') {
    if (cfg.compactionEffort) {
      payload.reasoning = { ...payload.reasoning, effort: cfg.compactionEffort };
      changes.push(`reasoning.effort=${cfg.compactionEffort}`);
    }
    if (cfg.compactionMaxOutput) {
      payload.max_output_tokens = lowerCap(payload.max_output_tokens, cfg.compactionMaxOutput);
      changes.push(`max_output_tokens=${payload.max_output_tokens}`);
    }
  } else if (kind === 'turn' && afterTool) {
    if (cfg.afterToolBudget) {
      payload.reasoning_budget_tokens = lowerCap(payload.reasoning_budget_tokens, cfg.afterToolBudget);
      changes.push(`reasoning_budget_tokens=${payload.reasoning_budget_tokens}`);
    }
    if (cfg.afterToolEffort) {
      payload.reasoning = { ...payload.reasoning, effort: cfg.afterToolEffort };
      changes.push(`reasoning.effort=${cfg.afterToolEffort}`);
    }
    if (cfg.afterToolMaxOutput) {
      payload.max_output_tokens = lowerCap(payload.max_output_tokens, cfg.afterToolMaxOutput);
      changes.push(`max_output_tokens=${payload.max_output_tokens}`);
    }
  }
  return changes;
}
