// The start animation (frontend/src/index.html, #boot) while the main thread is busy, as it is when
// the app opens on the phone: how many frames reach the screen, and the longest freeze. Runs as the
// installed app, in a hidden Edge. Needs `ng serve` on 4200.
//   node scripts/measure-boot.mjs [label] [busy ms in every 100, default 85] [frames to show]
// Writes the frames side by side to <temp>/msal2-motion/boot-<label>/sheet.png
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [label = 'now', busy = '85', at = '300,600,900,1200,1500,1800,2100,2300,2500,2800,3200,3600'] = process.argv.slice(2);
const ROOT = join(tmpdir(), 'msal2-motion');
const port = 9300 + Math.floor(Math.random() * 500);
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--remote-debugging-port=' + port,
  '--user-data-dir=' + join(ROOT, 'edge-' + port), '--no-first-run', '--window-size=375,812', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  target = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page'), () => null);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const waiting = new Map();
let shots = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id) { waiting.get(d.id)?.(d); waiting.delete(d.id); }
  if (d.method === 'Page.screencastFrame') {
    shots.push([d.params.metadata.timestamp * 1000, d.params.data]);
    send('Page.screencastFrameAck', { sessionId: d.params.sessionId });
  }
};
const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'display-mode', value: 'standalone' }] });
// once without the load, so the files are in the cache as in the installed app
await send('Page.navigate', { url: 'http://localhost:4200/login' });
await sleep(5000);
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__boot = { drawn: 0, inSvg: [] };
  const tick = () => { if (performance.now() < 2500) { window.__boot.drawn++; requestAnimationFrame(tick); } }; requestAnimationFrame(tick);
  setTimeout(() => (window.__boot.inSvg = [...new Set(document.getAnimations().filter((a) => a.playState === 'running').map((a) => a.effect.target).filter((e) => e instanceof SVGElement && e.ownerSVGElement).map((e) => e.getAttribute('class')))]), 900);
  Object.defineProperty(navigator,'standalone',{get:()=>true});
  if (${Number(busy)}) { const t = setInterval(() => { if (performance.now() > 3600) return clearInterval(t); const e = performance.now() + ${Number(busy)}; while (performance.now() < e); }, 100); }` });
shots = [];
await send('Page.startScreencast', { format: 'jpeg', quality: 80, everyNthFrame: 1 });
await send('Page.navigate', { url: 'http://localhost:4200/login?again' });
await sleep(5500);
await send('Page.stopScreencast');
const start = (await send('Runtime.evaluate', { expression: 'performance.timeOrigin', returnByValue: true })).result.result.value;
const seen = (await send('Runtime.evaluate', { expression: 'window.__boot', returnByValue: true })).result.result.value;
const gone = (await send('Runtime.evaluate', { expression: '!document.getElementById("boot")', returnByValue: true })).result.result.value;
const frames = shots.map(([t, d]) => [Math.round(t - start), d]).filter(([t]) => t >= 0);
const live = frames.filter(([t], i) => t >= 400 && t <= 2500 && frames[i - 1]?.[1] !== frames[i][1]).map(([t]) => t);
const gaps = live.slice(1).map((t, i) => t - live[i]);
console.log(`${label}: ${live.length} frames from 0.4 to 2.5s (${Math.round(live.length / 2.1)} a second), longest freeze ${Math.max(...gaps)}ms, start screen gone: ${gone}`);
console.log(`  the main thread drew ${seen.drawn} frames in 2.5s; animated inside an SVG (Safari draws these on the main thread): ${seen.inSvg.join(', ') || 'none'}`);

const dir = join(ROOT, 'boot-' + label);
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const times = at.split(',').map(Number);
times.forEach((t, i) => writeFileSync(join(dir, i + '.jpg'), Buffer.from((frames.filter(([ms]) => ms <= t).at(-1) ?? frames[0])[1], 'base64')));
writeFileSync(join(dir, 'sheet.html'), '<body style="margin:0;background:#888;display:grid;grid-template-columns:repeat(6,250px);gap:4px;font:14px sans-serif">'
  + times.map((t, i) => `<div>${t}ms<br><img width=250 src="${i}.jpg"></div>`).join(''));
await send('Emulation.setDeviceMetricsOverride', { width: 1530, height: 1160, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: 'file:///' + join(dir, 'sheet.html').replace(/\\/g, '/') });
await sleep(1000);
writeFileSync(join(dir, 'sheet.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
await Promise.race([send('Browser.close'), sleep(2000)]);
ws.close();
edge.kill();
