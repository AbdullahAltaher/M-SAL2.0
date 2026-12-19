// Records the approve motion of the review page frame by frame, in a hidden Edge at full speed (the
// built-in browser may draw only a few frames a second). Needs `ng serve` on 4200; all data is the
// mock's (frontend/dev/mock-api.js). Writes one JPG per frame and log.txt to the temp folder.
//   node scripts/measure-motion.mjs <label> <requests 1-3> <server delay ms> [fail]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [label = 'run', n = '1', delay = '250', fail] = process.argv.slice(2);
const S = join(tmpdir(), 'msal2-motion');
const port = 9300 + Math.floor(Math.random() * 500);
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--remote-debugging-port=' + port,
  '--user-data-dir=' + S + '/edge-' + port, '--no-first-run', '--window-size=375,812', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) { await sleep(200); try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch {} }
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const wait = new Map(); const shots = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id); }
  if (d.method === 'Page.screencastFrame') { shots.push([d.params.metadata.timestamp * 1000, d.params.data]); send('Page.screencastFrameAck', { sessionId: d.params.sessionId }); } };
const send = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const run = async (expression) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${expression}})()`, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) console.log('ERR', JSON.stringify(r.result.exceptionDetails).slice(0, 600)); return r.result.result?.value; };
await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
await send('Page.navigate', { url: 'http://localhost:4200/login' }); await sleep(5000);
await run(`window.__mockGo='/expenses/home'; await import('/dev/mock-api.js?'+Date.now()); await new Promise(r=>setTimeout(r,2500));
 __mock.delay=${delay}; __mock.pending=__mock.pending.slice(0,${n}); __mock.pending.forEach(p=>p.categoryId='c-food');
 document.querySelector('.g-pending').click(); await new Promise(r=>setTimeout(r,2000));
 document.querySelectorAll('app-pending-card').forEach(c=>c.querySelector('.pc-sugg button')?.click()); await new Promise(r=>setTimeout(r,500)); ${fail ? '__mock.failNext=true;' : ''}`);
await send('Page.startScreencast', { format: 'jpeg', quality: 60, everyNthFrame: 1 });
await sleep(200);
const res = await run(`const t0=performance.now(), wall=Date.now(); const out=[]; let last='', prev=0, longest=0, frames=0;
 const q=s=>document.querySelector(s), o=(e,p)=>e?(+getComputedStyle(e,p).opacity).toFixed(2):'-', y=e=>e?Math.round(e.getBoundingClientRect().top):'-';
 const rec=new Promise(res=>{const f=()=>{const t=Math.round(performance.now()-t0); frames++; longest=Math.max(longest,t-prev); prev=t;
  const pcs=[...document.querySelectorAll('app-pending-card')], m=document.documentElement.dataset.motion;
  const s=[location.pathname.split('/').pop(), pcs.map(c=>getComputedStyle(c).display==='none'?'gone':o(c)+'@'+y(c)).join(',')||'-', q('.coin-flight')?'coin '+o(q('.coin-flight'))+'@'+y(q('.coin-flight')):'-',
   m?m+' '+o(document.documentElement,'::view-transition-old(page)')+'>'+o(document.documentElement,'::view-transition-new(page)'):'-', 'ban '+y(q('.g-pending')), 'hero '+y(q('.g-hero')), q('.g-hero-big')?.textContent||'-',
   'rows '+[...document.querySelectorAll('.x-row')].map(y).join(','), 'toast '+o(q('.toast')), 'gr '+o(q('.gr-float'))].join(' | ');
  if(s!==last){out.push(t+' '+s);last=s} if(t<4500)requestAnimationFrame(f);else res()};requestAnimationFrame(f)});
 q('.pc-acts .primary').click(); await rec; return {wall,out,longest,frames};`);
await send('Page.stopScreencast');
const dir = S + '/shots/' + label; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
for (const [t, d] of shots) { const ms = Math.round(t - res.wall); if (ms >= -50) writeFileSync(`${dir}/${String(Math.max(0, ms)).padStart(4, '0')}.jpg`, Buffer.from(d, 'base64')); }
writeFileSync(dir + '/log.txt', res.out.join('\n'));
console.log('frames', res.frames, 'longest gap', res.longest, 'shots', shots.length);
let lastT = -99; for (const l of res.out) { const t = parseInt(l); if (t - lastT >= 45) { console.log(l); lastT = t; } }
console.log('frames in', dir);
// closes the whole browser: killing the first process would leave the others running
await Promise.race([send('Browser.close'), sleep(2000)]);
ws.close();
edge.kill();
