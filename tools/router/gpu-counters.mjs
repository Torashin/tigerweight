// Windows GPU memory counters from one long-lived PowerShell process (one Get-Counter call per interval, not one process
// per sample). Counters: \GPU Adapter Memory(*)\Dedicated|Shared Usage and \GPU Process Memory(pid_<engine>_*)\... for
// Basalt or the Strata engine processes (strata-q4-lite, strata, strata-inkling under ...\Strata\components\). Values are bytes.
// The engine's shared usage is never zero: its pinned RAM experts count as shared.
import { spawn } from 'node:child_process';

const MiB = 1024 * 1024;
const ENGINE_NAMES = ['strata-q4-lite', 'strata', 'strata-inkling'];

// The loop ends when the router process is gone: Windows does not end a child with its parent, and the supervisor
// restarts the router.
export function samplerScript(intervalSeconds, parentPid = process.pid, basalt = false) {
  const processes = basalt ? "@(Get-Process -Name 'basalt')" : `@(Get-Process -Name ${ENGINE_NAMES.map(n => `'${n}'`).join(',')} | Where-Object { $_.Path -like '*\\Strata\\components\\*' })`;
  return `
$ErrorActionPreference = 'SilentlyContinue'
while (Get-Process -Id ${parentPid}) {
  $procs = ${processes}
  $paths = @('\\GPU Adapter Memory(*)\\Dedicated Usage', '\\GPU Adapter Memory(*)\\Shared Usage')
  foreach ($p in $procs) { $paths += "\\GPU Process Memory(pid_$($p.Id)_*)\\Dedicated Usage"; $paths += "\\GPU Process Memory(pid_$($p.Id)_*)\\Shared Usage" }
  $s = Get-Counter -Counter $paths -MaxSamples 1
  $lines = @("begin")
  foreach ($p in $procs) { $lines += "proc\`t$($p.Id)\`t$($p.Name)" }
  foreach ($c in $s.CounterSamples) { $lines += "ctr\`t$($c.Path)\`t$([int64]$c.CookedValue)" }
  $lines += 'end'
  [Console]::Out.WriteLine(($lines -join "\`n"))
  [Console]::Out.Flush()
  Start-Sleep -Seconds ${intervalSeconds}
}`;
}

const ADAPTER_RE = /\\gpu adapter memory\((luid_[^)]*)\)\\(dedicated|shared) usage$/i;
const PROCESS_RE = /\\gpu process memory\(pid_(\d+)_(luid_[^)]*?)(?:_eng_\d+)?\)\\(dedicated|shared) usage$/i;
const luidOf = instance => instance.toLowerCase().replace(/_phys_\d+$/, '');

// One block of sampler lines (between "begin" and "end") -> { at, engines: [{pid, name}], adapters, processes }.
// adapters: luid -> { dedicatedMiB, sharedMiB }; processes: pid -> { luid, dedicatedMiB, sharedMiB } (summed per pid).
export function parseSampleBlock(lines, at = Date.now()) {
  const engines = [];
  const adapters = new Map();
  const processes = new Map();
  for (const line of lines) {
    const [kind, a, b] = line.split('\t');
    if (kind === 'proc') engines.push({ pid: Number(a), name: b });
    if (kind !== 'ctr') continue;
    const mib = Number(b) / MiB;
    const adapter = ADAPTER_RE.exec(a.trim());
    if (adapter) {
      const key = luidOf(adapter[1]);
      const entry = adapters.get(key) ?? { dedicatedMiB: 0, sharedMiB: 0 };
      entry[`${adapter[2].toLowerCase()}MiB`] += mib;
      adapters.set(key, entry);
      continue;
    }
    const proc = PROCESS_RE.exec(a.trim());
    if (proc) {
      const pid = Number(proc[1]);
      const entry = processes.get(pid) ?? { luid: luidOf(proc[2]), dedicatedMiB: 0, sharedMiB: 0 };
      entry[`${proc[3].toLowerCase()}MiB`] += mib;
      processes.set(pid, entry);
    }
  }
  return { at, engines, adapters, processes };
}

// -> { adapterDedicatedMiB, adapterSharedMiB, engineDedicatedMiB, engineSharedMiB, othersMiB, enginePids } or null.
// The adapter is the one the engine uses; with no engine running, the adapter with the most dedicated use (the card).
export function summarize(sample) {
  if (!sample || sample.adapters.size === 0) return null;
  const enginePids = sample.engines.map(e => e.pid).filter(pid => sample.processes.has(pid));
  let luid = enginePids.length ? sample.processes.get(enginePids[0]).luid : null;
  if (!luid || !sample.adapters.has(luid)) {
    luid = [...sample.adapters.entries()].sort((x, y) => y[1].dedicatedMiB - x[1].dedicatedMiB)[0][0];
  }
  const adapter = sample.adapters.get(luid);
  let engineDedicatedMiB = 0;
  let engineSharedMiB = 0;
  for (const pid of enginePids) {
    const p = sample.processes.get(pid);
    if (p.luid !== luid) continue;
    engineDedicatedMiB += p.dedicatedMiB;
    engineSharedMiB += p.sharedMiB;
  }
  const round = n => Math.round(n);
  return {
    at: sample.at,
    adapterDedicatedMiB: round(adapter.dedicatedMiB),
    adapterSharedMiB: round(adapter.sharedMiB),
    engineDedicatedMiB: round(engineDedicatedMiB),
    engineSharedMiB: round(engineSharedMiB),
    othersMiB: round(Math.max(0, adapter.dedicatedMiB - engineDedicatedMiB)),
    enginePids,
  };
}

// Starts the sampler. latest() is the last summary; next(timeoutMs) waits for a sample taken after the call.
export function startCounterSampler({ basalt = false, intervalSeconds = 3, log = () => {}, onSample = () => {}, spawnFn = spawn, restartMs = 30_000 } = {}) {
  let latest = null;
  let waiters = [];
  let child = null;
  let stopped = false;

  const deliver = summary => {
    latest = summary;
    const ready = waiters;
    waiters = [];
    for (const w of ready) w(summary);
    onSample(summary);
  };

  const launch = () => {
    child = spawnFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', samplerScript(intervalSeconds, process.pid, basalt)], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    let buffer = '';
    let block = null;
    child.stdout.setEncoding('utf8').on('data', chunk => {
      buffer += chunk;
      let nl;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl).replace(/\r$/, '');
        buffer = buffer.slice(nl + 1);
        if (line === 'begin') block = [];
        else if (line === 'end' && block) {
          deliver(summarize(parseSampleBlock(block)));
          block = null;
        } else if (block) block.push(line);
      }
    });
    child.once('error', error => void log(`vram sampler error: ${error.message}`));
    child.once('exit', code => {
      child = null;
      if (stopped) return;
      void log(`vram sampler exited ${code}; restarting in ${restartMs / 1000}s`);
      setTimeout(() => { if (!stopped) launch(); }, restartMs).unref?.();
    });
  };
  launch();

  return {
    latest: () => latest,
    next: (timeoutMs = intervalSeconds * 3000) => new Promise(resolve => {
      const timer = setTimeout(() => {
        waiters = waiters.filter(w => w !== done);
        resolve(null);
      }, timeoutMs);
      const done = summary => {
        clearTimeout(timer);
        resolve(summary);
      };
      waiters.push(done);
    }),
    stop: () => {
      stopped = true;
      child?.kill();
    },
  };
}
