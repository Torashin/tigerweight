#!/usr/bin/env node
// Usage: node tools/agent-tests/run.mjs --model <id> --scenario <name[,name]|all> [options]; see README.md.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { claudeArgs, claudeVersion, localSettings, runTurn as claudeTurn } from './lib/claude.mjs';
import { DEFAULT_HOME, buildArgs, codexVersion, runTurn as codexTurn } from './lib/codex.mjs';
import { copyWorkspaceFiles, hookOverrides, trustOverride } from './lib/hooks.mjs';
import { runScenario } from './lib/scenario-run.mjs';
import { SCENARIOS, byName } from './scenarios/index.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const { values: v } = parseArgs({
  options: {
    model: { type: 'string' }, driver: { type: 'string', default: 'codex' }, 'compact-every': { type: 'string' }, instructions: { type: 'string' }, 'replace-instructions': { type: 'boolean' }, scenario: { type: 'string', default: 'all' }, out: { type: 'string' },
    override: { type: 'string', multiple: true }, 'compact-limit': { type: 'string' }, 'context-window': { type: 'string' },
    effort: { type: 'string' }, 'base-url': { type: 'string' }, provider: { type: 'string' }, 'codex-home': { type: 'string' }, 'claude-home': { type: 'string' },
    sandbox: { type: 'string' }, 'keep-mcp': { type: 'boolean' }, turns: { type: 'string' }, 'max-probes': { type: 'string' },
    'no-probe': { type: 'boolean' }, 'turn-timeout': { type: 'string', default: '900' }, 'max-minutes': { type: 'string' },
    keep: { type: 'boolean' }, hooks: { type: 'string' }, 'workspace-files': { type: 'string' }, 'dry-run': { type: 'boolean' }, help: { type: 'boolean' }
  }
});
if (v.help || !v.model) {
  console.log('node tools/agent-tests/run.mjs --model <id> --scenario <name|a,b|all> [--out file] [--compact-limit N] [--context-window N]\n  [--effort low|medium|high] [--override key=value]... [--turns N] [--max-probes N] [--no-probe] [--turn-timeout S]\n  [--max-minutes M] [--base-url URL --provider NAME] [--codex-home DIR] [--sandbox MODE] [--keep-mcp] [--keep] [--dry-run]\n  [--hooks hooks.json] [--workspace-files DIR]\n  [--driver codex|claude]  claude = reference run through Claude Code (e.g. --model haiku); uses --compact-every N instead of --compact-limit\n  [--claude-home DIR]  with --driver claude: a Claude Code settings folder that points to a local model\n  [--instructions FILE]  extra instructions; with --claude-home, --replace-instructions puts them in place of Claude Code\'s own');
  process.exit(v.help ? 0 : 2);
}
const names = v.scenario === 'all' ? SCENARIOS.map(s => s.name) : v.scenario.split(',');
const scenarios = names.map(n => byName(n) || (console.error(`unknown scenario: ${n}`), process.exit(2)));
if (v.out && scenarios.length > 1) { console.error('--out needs a single scenario'); process.exit(2); }
if (v['replace-instructions'] && !(v.instructions && v['claude-home'])) { console.error('--replace-instructions needs --instructions and --claude-home'); process.exit(2); }
if (!['codex', 'claude'].includes(v.driver)) { console.error('--driver must be codex or claude'); process.exit(2); }
const claude = v.driver === 'claude';
if (v['claude-home'] && !claude) { console.error('--claude-home needs --driver claude'); process.exit(2); }
const claudeHome = v['claude-home'] ? resolve(v['claude-home']) : undefined;
const claudeEnv = claudeHome ? localSettings(claudeHome).env : undefined; // stops here if it would reach a cloud account
if (claude) {
  // These only steer Codex. Ignoring them here could send a run to the cloud account by mistake.
  const wrong = ['base-url', 'provider', 'context-window', 'compact-limit', 'sandbox'].filter(k => v[k] !== undefined);
  if (wrong.length) { console.error(`--driver claude doesn't use --${wrong.join(', --')}; set them in the --claude-home folder`); process.exit(2); }
}
const day = new Date().toISOString().slice(0, 10);
// --hooks: session hooks via -c, trusted through the app server (lib/hooks.mjs); the live profile is not edited.
const hookArgs = v.hooks ? hookOverrides(v.hooks) : [];
if (v.hooks && !claude && !v['dry-run']) hookArgs.push(await trustOverride(hookArgs));
const num = x => x === undefined ? undefined : Number(x);

for (const scenario of scenarios) {
  const cfg = {
    model: v.model, driver: v.driver, reference: claude && !claudeHome, claudeHome, instructionsFile: v.instructions, replaceInstructions: v['replace-instructions'], home: v['codex-home'] || DEFAULT_HOME, effort: v.effort, baseUrl: v['base-url'], provider: v.provider,
    sandbox: v.sandbox, keepMcp: v['keep-mcp'], mcp: scenario.mcp, overrides: [...(v.override || []), ...hookArgs],
    contextWindow: claude ? num(claudeEnv?.CLAUDE_CODE_MAX_CONTEXT_TOKENS) : num(v['context-window']) ?? scenario.defaults?.contextWindow,
    compactLimit: claude ? undefined : num(v['compact-limit']) ?? scenario.defaults?.compactLimit
  };
  const compactEvery = claude ? num(v['compact-every']) ?? (claudeHome ? undefined : scenario.defaults?.claudeCompactEvery) : undefined;
  const modelDir = claude ? `claude-${v.model}` : v.model;
  const out = v.out ? resolve(v.out) : join(root, 'results', day, modelDir.replace(/[^\w.-]+/g, '_'), `${scenario.name}.json`);
  const ws = mkdtempSync(join(tmpdir(), `eval-${scenario.name}-`));
  if (v['workspace-files']) copyWorkspaceFiles(v['workspace-files'], ws);
  if (v['dry-run']) {
    console.log(`${scenario.name}: ${scenario.turns.length} turns, workspace ${ws}, out ${out}\n  ${claude ? 'claude ' + claudeArgs(cfg, {}).join(' ') + ` (compact every ${compactEvery ?? 'never'} turns)` : 'codex ' + buildArgs(cfg, { ws }).join(' ')}`);
    rmSync(ws, { recursive: true, force: true });
    continue;
  }
  console.log(`== ${scenario.name} (${v.model}) in ${ws}`);
  const result = await runScenario(scenario, {
    cfg, ws, runTurn: claude ? claudeTurn : codexTurn, compactEvery, log: console.log, turnTimeoutS: num(v['turn-timeout']), maxMinutes: num(v['max-minutes']),
    maxTurns: num(v.turns), maxProbes: num(v['max-probes']), probe: !v['no-probe']
  });
  result.config.compactEvery = compactEvery;
  result.codexVersion = claude ? null : codexVersion();
  result.claudeVersion = claude ? claudeVersion() : null;
  result.workspace = v.keep ? ws : null;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(result, null, 2));
  console.log(`   checks ${result.scores.checksPassed}  probes ${result.scores.probes}  compactions ${result.metrics.compactions}  loop ${result.metrics.loop.flag}  -> ${out}`);
  if (!v.keep) rmSync(ws, { recursive: true, force: true });
}
