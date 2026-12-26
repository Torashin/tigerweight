// Trim at load: before a model starts, ask Windows to move idle program memory out of RAM (trim-ram.ps1), so the engine
// finds more RAM available and page-locks more experts there. The same Qwen4 settings decoded at 34-44 tok/s
// with 7.4 GiB available at load and 83-97 with 14 GiB (wiki/ram-decides-speed.md).
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./trim-ram.ps1', import.meta.url));

function runScript() {
  return new Promise((resolve, reject) => {
    execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT], { timeout: 60000, windowsHide: true },
      (error, stdout) => (error ? reject(error) : resolve(stdout)));
  });
}

// -> { trimmed, available_gib_before, available_gib_after } from the script's last output line.
export async function trimRam(run = runScript) {
  const lines = (await run()).trim().split(/\r?\n/);
  return JSON.parse(lines[lines.length - 1]);
}
