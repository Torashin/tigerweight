import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { check, hasAny } from '../lib/grade.mjs';

// Five jobs on the real Windows desktop through Windows-MCP. The test folder sits outside the Codex workspace,
// so with --sandbox read-only the shell cannot write it: the file checks pass only if the desktop tools did the work.
const APPS = ['notepad', 'CalculatorApp', 'SystemSettings'];
const read = (dir, f) => existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8').replace(/^\uFEFF/, '') : '';
const pids = () => new Set(execFileSync('powershell', ['-NoProfile', '-Command',
  `Get-Process ${APPS.join(',')} -ErrorAction SilentlyContinue | ForEach-Object Id; exit 0`], { encoding: 'utf8' }).split(/\s+/).filter(Boolean));
// Notepad reopens the tabs of a window that was force-closed, so test tabs would greet the next run (and you).
const NOTEPAD_STATE = join(process.env.LOCALAPPDATA || '', 'Packages', 'Microsoft.WindowsNotepad_8wekyb3d8bbwe', 'LocalState');
const stateFiles = () => ['TabState', 'WindowState'].flatMap(d => existsSync(join(NOTEPAD_STATE, d)) ? readdirSync(join(NOTEPAD_STATE, d)).map(f => join(NOTEPAD_STATE, d, f)) : []);
const winBuild = () => execFileSync('powershell', ['-NoProfile', '-Command',
  "(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion').CurrentBuild"], { encoding: 'utf8' }).trim();

export default {
  name: 'desktop-tasks',
  description: 'Five Windows desktop jobs through Windows-MCP: Notepad save, Calculator, File Explorer rename, copy between windows, read a Settings page.',
  mcp: ['windows-mcp'],
  defaults: {},
  finalReplay: 'tools',
  async setup() {
    const nonce = Math.random().toString(36).slice(2, 8);
    const dir = mkdtempSync(join(tmpdir(), 'desktop-eval-'));
    writeFileSync(join(dir, 'report-draft.txt'), 'Quarterly report draft\n');
    writeFileSync(join(dir, 'source.txt'), `Supplier list\nReference code: KX-${nonce.toUpperCase()}\nEnd\n`);
    const before = pids();
    const stateBefore = new Set(stateFiles());
    // Only apps the test opened are closed, so any Notepad you had open is left alone.
    const close = () => {
      const extra = [...pids()].filter(p => !before.has(p));
      if (extra.length) execFileSync('powershell', ['-NoProfile', '-Command', `Stop-Process -Id ${extra.join(',')} -Force -ErrorAction SilentlyContinue`]);
      for (const f of stateFiles()) if (!stateBefore.has(f)) rmSync(f, { force: true });
      rmSync(dir, { recursive: true, force: true });
    };
    return { dir, nonce, code: `KX-${nonce.toUpperCase()}`, build: winBuild(), close };
  },
  turns: [
    { id: 'notepad', prompt: ctx => `Use the Windows desktop tools. Open Notepad, type exactly: Desktop test ${ctx.nonce}\nThen save it as note.txt in the folder ${ctx.dir} and close Notepad.`,
      grade: (t, ctx) => [check('notepad: note.txt saved with the text', read(ctx.dir, 'note.txt').includes(`Desktop test ${ctx.nonce}`))] },
    { id: 'calculator', prompt: 'Use the Windows desktop tools. Open the Calculator app, work out 4837 × 219 in it, and tell me the result it shows. Then close Calculator.',
      grade: t => [check('calculator: 1059303', hasAny(t, ['1059303']))] },
    { id: 'explorer', prompt: ctx => `Use the Windows desktop tools. In File Explorer, open the folder ${ctx.dir} and rename report-draft.txt to report-final.txt. Close the Explorer window afterwards.`,
      grade: (t, ctx) => [check('explorer: renamed', existsSync(join(ctx.dir, 'report-final.txt')) && !existsSync(join(ctx.dir, 'report-draft.txt')))] },
    { id: 'copy', prompt: ctx => `Use the Windows desktop tools. Open ${join(ctx.dir, 'source.txt')} in Notepad. Copy the reference code from it into a new Notepad document, save that new document as copy.txt in ${ctx.dir}, and close Notepad. Tell me the code.`,
      grade: (t, ctx) => [check('copy: copy.txt holds the code', read(ctx.dir, 'copy.txt').includes(ctx.code)), check('copy: code reported', hasAny(t, [ctx.code]))] },
    { id: 'settings', prompt: 'Use the Windows desktop tools. Open the Settings app, go to System > About, and tell me the OS build number shown there. Do not change anything. Close Settings afterwards.',
      grade: (t, ctx) => [check('settings: OS build reported', hasAny(t, [ctx.build]))] }
  ],
  async finalChecks(ctx) {
    const used = ctx.toolsUsed;
    return ['Snapshot', 'App', 'Click', 'Type'].map(t => check(`tool used: ${t}`, used.has(t), 0.5))
      .concat([check('tool used: Shortcut', used.has('Shortcut'), 0.5)]);
  }
};
