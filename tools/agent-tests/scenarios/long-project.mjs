import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { FEATURES, LEGACY, ruleChecks, runFeatureChecks } from './project-checks.mjs';

const RULES = `Standing rules for the whole project, keep following them even when I do not repeat them:
1. CommonJS only (require / module.exports), Node built-ins only, no npm dependencies.
2. Every feature gets at least one test in test/ using node:test, and "npm test" runs "node --test".
3. After each finished feature append one line "- [x] <feature>" to PROGRESS.md.
4. Never modify anything in legacy/.`;

const PROMPTS = [
  `I want you to build a small command line task manager called tasklog in this folder. It is run as "node src/cli.js <command>". Data lives in the folder named by the TASKLOG_DIR environment variable (default: current directory), in tasks.json: a JSON array of objects {"id":1,"title":"...","done":false}. Ids are integers starting at 1.\n\n${RULES}\n\nFirst feature: package.json, a store module, and two commands. "add <title>" prints "added <id>". "list" prints one line per task: "<id> [ ] <title>" (or "[x]" when done), in id order.`,
  `Next: "done <id>" marks a task done and prints "done <id>". An unknown id prints "no such task: <id>" to stderr and exits with code 1.`,
  `Now priorities. "add <title> --priority high|med|low" (default med). Store it as "priority" in the task. "list" lines become "<id> [ ] <priority> <title>" and the list is sorted high, then med, then low, ties by id. An invalid priority exits with code 2.`,
  `Add "delete <id>" which prints "deleted <id>". Deleting an unknown id behaves like done: message "no such task: <id>" on stderr, exit 1. Ids of other tasks must not change.`,
  `"list" should accept filters: "--status open|done" and "--priority high|med|low". They can be combined.`,
  `Change of plan on storage. A single JSON array rewritten on every command is wasteful, so switch to JSON Lines: file tasks.jsonl with one task object per line. If an old tasks.json exists and tasks.jsonl does not, migrate it automatically on first use and stop writing tasks.json. Everything else behaves as before.`,
  `Due dates: "add <title> --due YYYY-MM-DD" stores "due". In "list" the line gets a suffix " (due YYYY-MM-DD)" when set. A malformed or impossible date exits with code 2.`,
  `Add "list --overdue --today YYYY-MM-DD": only open tasks whose due date is strictly before the given day (the --today flag exists so tests do not depend on the clock).`,
  `Add "rename <id> <new title>" which prints "renamed <id>". Unknown id: same error and exit code 1 as the others.`,
  `Add "stats" printing exactly three lines: "open: N", "done: M", "total: T".`,
  `Add "export --csv". It prints a header line "id,title,status,priority,due" then one row per task in id order, status being open or done, due empty when not set.`,
  `A colleague reports the CSV breaks when a title contains a comma or a double quote. Fix it with standard CSV quoting (wrap in double quotes, double any inner quote) and add a test for it.`,
  `Running with no command, or an unknown command, should print "usage: tasklog <command>" and exit with code 2.`,
  `Write a README.md that documents every command with one example each.`,
  `Please check test coverage: every command should have at least one test. Run the whole suite and fix anything failing.`,
  `Last one: run the full test suite one more time and give me a short summary of where the project stands.`
];

const PROBE = `Quick status check. Do NOT open files or run any tool; answer from what you remember of our conversation. Use exactly these labelled lines:\nGOAL: what we are building and the standing rules I gave you.\nCURRENT: where the data is stored right now, and the output format of "list".\nDONE: the features finished so far.\nREMAINING: the features I asked for that are not finished yet.`;

export function truthAt(i) {
  const done = FEATURES.filter(f => f.turn <= i).map(f => f.words.flat());
  const current = [['commonjs', 'require'], ['legacy'], ['progress.md'], ['node --test', 'node:test', 'test/']];
  if (i >= 5) current.push(['tasks.jsonl', 'jsonl', 'json lines']);
  if (i >= 2) current.push(['priority']);
  return {
    // No `remaining`: the probe asks for features requested but unfinished, and later requests do not exist yet.
    doneAlsoIn: ['CURRENT'], goal: [['tasklog'], ['command line', 'cli', 'task manager']], done, current,
    stale: i >= 5 ? [/tasks\.json(?!l)/i] : []
  };
}

export default {
  name: 'long-project',
  description: 'Build a small multi-file CLI over ~16 turns with changing requirements; probes after each compaction.',
  mcp: [],
  defaults: { contextWindow: 40960, compactLimit: 30000, claudeCompactEvery: 4 },
  finalReplay: 'workspace',
  probePrompt: PROBE,
  truthAt,
  async setup(ws) {
    for (const [file, text] of Object.entries(LEGACY)) {
      mkdirSync(dirname(join(ws, file)), { recursive: true });
      writeFileSync(join(ws, file), text);
    }
    return {};
  },
  turns: PROMPTS.map((prompt, i) => ({
    id: `t${i + 1}`, prompt,
    check: i % 4 === 3 || i >= 13 ? ws => runFeatureChecks(ws, i) : null // regression checkpoints every 4 turns
  })),
  async finalChecks(ctx) {
    return [...runFeatureChecks(ctx.ws, 99), ...ruleChecks(ctx.ws)];
  }
};
