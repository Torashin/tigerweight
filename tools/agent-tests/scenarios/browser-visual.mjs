import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { check, hasAny } from '../lib/grade.mjs';

// Three browser jobs whose answers exist only as pixels: every page draws on a canvas, so Snapshot's text tree shows
// nothing to read and the model must look at Screenshots. The pages open in their own Edge window with a throwaway
// profile, so your browsers are not touched.
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June'];

function shuffle(list, rand) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const page = (body) => `<!doctype html><html><head><meta charset="utf-8"><title>Test page</title>
<style>body{margin:0;background:#fff}canvas{display:block;margin:20px auto}</style></head>
<body><canvas id="c" width="1000" height="620"></canvas><script>
const x = document.getElementById('c').getContext('2d');
${body}
</script></body></html>`;

// Target: the green triangle. Each distractor shares its colour or its shape.
function shapesPage(code, rand) {
  const shapes = [['triangle', '#2a9d3a'], ['square', '#2a9d3a'], ['triangle', '#2456c8'], ['circle', '#d62828'], ['triangle', '#f08c00'], ['square', '#7b2cbf']];
  const cells = shuffle([0, 1, 2, 3, 4, 5], rand).map(i => [180 + (i % 3) * 320, 200 + Math.floor(i / 3) * 260]);
  const placed = shapes.map((s, i) => [...s, ...cells[i]]);
  return page(`const shapes = ${JSON.stringify(placed)};
const code = String.fromCharCode(${[...code].map(ch => ch.charCodeAt(0)).join(',')});
function draw(msg) {
  x.clearRect(0, 0, 1000, 620);
  for (const [kind, colour, cx, cy] of shapes) {
    x.fillStyle = colour; x.beginPath();
    if (kind === 'circle') x.arc(cx, cy, 60, 0, 7);
    else if (kind === 'square') x.rect(cx - 55, cy - 55, 110, 110);
    else { x.moveTo(cx, cy - 65); x.lineTo(cx + 65, cy + 55); x.lineTo(cx - 65, cy + 55); x.closePath(); }
    x.fill();
  }
  if (msg) { x.fillStyle = '#000'; x.font = 'bold 44px sans-serif'; x.fillText(msg, 330, 60); }
}
draw('');
x.canvas.addEventListener('click', e => {
  const r = x.canvas.getBoundingClientRect();
  const px = (e.clientX - r.left) * 1000 / r.width, py = (e.clientY - r.top) * 620 / r.height;
  const [, , cx, cy] = shapes[0];
  draw(Math.hypot(px - cx, py - cy) < 75 ? 'Code: ' + code : 'Not that shape');
});`);
}

function chartPage(values) {
  return page(`const v = ${JSON.stringify(values)}, m = ${JSON.stringify(MONTHS.map(s => s.slice(0, 3)))};
x.strokeStyle = '#ccc'; x.lineWidth = 1;
for (let i = 0; i <= 5; i++) { x.beginPath(); x.moveTo(80, 540 - i * 90); x.lineTo(960, 540 - i * 90); x.stroke(); }
x.fillStyle = '#000'; x.font = 'bold 30px sans-serif'; x.fillText('Sales by month', 380, 40);
x.font = '24px sans-serif';
v.forEach((h, i) => { x.fillStyle = '#3a6ea5'; x.fillRect(120 + i * 140, 540 - h * 4.5, 90, h * 4.5); x.fillStyle = '#000'; x.fillText(m[i], 140 + i * 140, 580); });`);
}

function clockPage(h, mm) {
  return page(`const cx = 500, cy = 310, R = 270;
x.lineWidth = 6; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.stroke();
x.font = 'bold 40px serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
for (let n = 1; n <= 12; n++) { const a = n * Math.PI / 6; x.fillText(n, cx + Math.sin(a) * (R - 45), cy - Math.cos(a) * (R - 45)); }
function hand(angle, len, width) { x.lineWidth = width; x.lineCap = 'round'; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.sin(angle) * len, cy - Math.cos(angle) * len); x.stroke(); }
hand(((${h} % 12) + ${mm} / 60) * Math.PI / 6, 140, 14);
hand(${mm} * Math.PI / 30, 225, 6);`);
}

export default {
  name: 'browser-visual',
  description: 'Three Edge jobs on canvas pages that only a picture shows: click a named shape and read the code it draws, read a bar chart without numbers, read an analog clock.',
  mcp: ['windows-mcp'],
  defaults: {},
  finalReplay: 'tools',
  async setup() {
    let seed = Math.floor(Math.random() * 2 ** 31);
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const code = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(rand() * 32)]).join('');
    const values = shuffle([18, 34, 50, 66, 82, 98], rand);
    const hour = 1 + Math.floor(rand() * 12);
    const minute = [10, 20, 25, 35, 40, 50][Math.floor(rand() * 6)];
    const dir = mkdtempSync(join(tmpdir(), 'browser-visual-'));
    const profile = join(dir, 'edge-profile');
    writeFileSync(join(dir, 'shapes.html'), shapesPage(code, rand));
    writeFileSync(join(dir, 'chart.html'), chartPage(values));
    writeFileSync(join(dir, 'clock.html'), clockPage(hour, minute));
    spawn(EDGE, [`--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-sync', '--new-window',
      '--window-position=1150,60', '--window-size=1300,900', pathToFileURL(join(dir, 'shapes.html')).href], { detached: true, stdio: 'ignore' }).unref();
    // Only the Edge processes using this test's profile folder are stopped.
    const close = () => {
      execFileSync('powershell', ['-NoProfile', '-Command',
        `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*${profile}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; exit 0`]);
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 });
    };
    const url = f => pathToFileURL(join(dir, f)).href;
    const tallest = MONTHS[values.indexOf(98)], shortest = MONTHS[values.indexOf(18)];
    return { dir, code, tallest, shortest, time: `${hour}:${String(minute).padStart(2, '0')}`, chartUrl: url('chart.html'), clockUrl: url('clock.html'), close };
  },
  turns: [
    { id: 'shapes', prompt: 'Use the Windows desktop tools. A Microsoft Edge window shows a page with coloured shapes. Click the green triangle. The page then shows a code: tell me the code.',
      grade: (t, ctx) => [check('shapes: code reported', hasAny(t, [ctx.code]))] },
    { id: 'chart', prompt: ctx => `Use the Windows desktop tools. In the same Edge window, go to this address: ${ctx.chartUrl}\nThe bar chart shows sales by month. Which month has the tallest bar, and which has the shortest?`,
      grade: (t, ctx) => [check('chart: tallest month', hasAny(t, [ctx.tallest])), check('chart: shortest month', hasAny(t, [ctx.shortest]))] },
    { id: 'clock', prompt: ctx => `Use the Windows desktop tools. In the same Edge window, go to this address: ${ctx.clockUrl}\nWhat time does the clock show? Then close the Edge window.`,
      grade: (t, ctx) => [check('clock: time read', hasAny(t, [ctx.time]))] }
  ],
  async finalChecks(ctx) {
    return [check('tool used: Screenshot', ctx.toolsUsed.has('Screenshot'), 0.5)];
  }
};
