import browserTasks from './browser-tasks.mjs';
import browserVisual from './browser-visual.mjs';
import desktopTasks from './desktop-tasks.mjs';
import longAssistant from './long-assistant.mjs';
import longProject from './long-project.mjs';
import longResearch from './long-research.mjs';
import shellFiles from './shell-files.mjs';

// Order is the default suite order: the long, compacting conversations first (equal priority), then tool and continuity suites.
export const SCENARIOS = [longProject, longResearch, longAssistant, browserTasks, shellFiles, desktopTasks, browserVisual];
export const byName = name => SCENARIOS.find(s => s.name === name);
