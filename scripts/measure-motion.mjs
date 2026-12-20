// Records a motion of the app frame by frame, in a hidden Edge at full speed (the built-in browser
// may draw only a few frames a second). Needs `ng serve` on 4200; all data is the mock's
// (frontend/dev/mock-api.js). Writes the frames, log.txt and sheet.html (the frames side by side)
// to the temp folder, and prints what moved.
//   node scripts/measure-motion.mjs <scenario> [server delay ms] [frames to show, such as 0,200,400]
//   scenarios: fold, item, item-swipe, add, approve, approve3, approve-fail, more, swap, menu, days, pick, date, remember, day, filter, settle, tab, section, stats, sheet-close, copy, delete, undo
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [name = 'add', delay = '250', at = '0,150,300,450,600,800,1000,1200,1500,1800,2200,2600'] = process.argv.slice(2);
const approve = (n, fail = '') => ({ go: '/expenses/home', before: `__mock.pending=__mock.pending.slice(0,${n}); __mock.pending.forEach(p=>p.categoryId='c-food');
  q('.g-pending').click(); await wait(2000); all('app-pending-card').forEach(c=>c.querySelector('.pc-sugg button')?.click()); await wait(600); ${fail}`, run: `q('.pc-acts .primary').click()` });
const more = `all('.xbar .xi').at(-1).click()`;
// a finger drags the second entry (its "copy" side is to the left, "delete" to the right) and lets go
const swipe = (to) => `await (async()=>{Element.prototype.setPointerCapture=()=>{}; const row=all('li.x-row')[1], b=row.getBoundingClientRect(), y=b.top+30, x=b.left+b.width/2;
  const ev=(t,dx)=>row.dispatchEvent(new PointerEvent(t,{pointerId:7,pointerType:'touch',clientX:x+dx,clientY:y,bubbles:true}));
  ev('pointerdown',0); for(let i=1;i<=12;i++){ev('pointermove',${to}*i/12); await wait(12)} ev('pointerup',${to});})();`;
// a budget as long as a real one (made-up names and amounts)
const bigBudget = `__mock.groups=[...Array(7)].map((_,g)=>({id:'bg'+g,title:'مجموعة '+(g+1),sortOrder:g,version:0,items:[...Array(8)].map((_,i)=>({id:'bi'+g+'x'+i,name:'بند '+(i+1),amount:String(50*(i+1))+'.00',isApprox:false,isDone:i%3===0,sortOrder:i,version:0}))}));
  all('.tab')[1].click(); await wait(1500); all('.tab')[0].click(); await wait(2500);`;
const SCENARIOS = {
  fold: { go: '/budget', before: bigBudget + `scrollTo(0,150); await wait(500);`, run: `all('.b-chev')[0].click(); setTimeout(()=>all('.b-chev')[0].click(),1300)` },
  item: { go: '/budget', before: bigBudget + `scrollTo(0,420); await wait(500);`, run: `all('.add-row-btn')[0].click(); setTimeout(()=>all('.b-group')[0].querySelectorAll('.row .x-vh button')[2].click(),1600)` },
  // an item of the budget is dragged away, then brought back
  'item-swipe': { go: '/budget', before: bigBudget + `scrollTo(0,150); await wait(500);`, run: `await (async()=>{Element.prototype.setPointerCapture=()=>{}; const row=all('.b-group .row')[2], b=row.getBoundingClientRect(), y=b.top+b.height/2, x=b.left+60;
    const ev=(t,dx)=>row.dispatchEvent(new PointerEvent(t,{pointerId:7,pointerType:'touch',clientX:x+dx,clientY:y,bubbles:true}));
    ev('pointerdown',0); for(let i=1;i<=16;i++){ev('pointermove',9*i); await wait(16)} ev('pointerup',144);})(); setTimeout(()=>q('.t-act').click(),1700);` },
  copy: { go: '/expenses/entries', run: swipe(-120) }, delete: { go: '/expenses/entries', run: swipe(120) },
  undo: { go: '/expenses/entries', before: swipe(120) + `; await wait(1800);`, run: `q('.t-act').click()` },
  add: { go: '/expenses/home', before: `__mock.pending=[]; __mock.bankBalance=null; q('.fab').click(); await wait(1200); all('.es-key')[1].click(); all('.es-cats button').find(b=>b.textContent.includes('أكل')).click(); await wait(900);
    q('.es-sugg button').click(); await wait(500); `, run: `q('.g-save').click()` },
  approve: approve(1), approve3: approve(3), 'approve-fail': approve(3, '__mock.failNext=true;'),
  more: { go: '/expenses/home', run: more },
  swap: { go: '/expenses/home', before: more + `; await wait(1200);`, run: `all('.g-mrow')[1].click()` },
  'sheet-close': { go: '/expenses/home', before: more + `; await wait(1200);`, run: `q('.sheet-x').click()` },
  menu: { go: '/expenses/home', run: `q('.who').click(); setTimeout(()=>q('.who').click(),900)` },
  days: { go: '/expenses/home', run: `scrollTo(0,200); q('.day-tog').click(); setTimeout(()=>q('.day-tog').click(),1400)` },
  pick: { go: '/expenses/pending', run: `q('.pc-chip').click(); setTimeout(()=>q('.pc-chip').click(),1200)` },
  // another day on home; a category in the entries' filter; the bank's difference in two operations
  day: { go: '/expenses/home', before: `__mock.bankBalance=null; q('.day-tog').click(); await wait(1200); scrollTo(0,330); await wait(500);`, run: `all('app-day-strip button:not([disabled])').at(-2).click(); setTimeout(()=>all('app-day-strip button:not([disabled])').at(-1).click(),1300)` },
  filter: { go: '/expenses/entries', before: `q('.x-filter').click(); await wait(800);`, run: `all('.g-col .g-fchip')[2].click(); setTimeout(()=>all('.g-col .g-fchip')[0].click(),1300)` },
  settle: { go: '/expenses/home', before: `all('.bd-bar button')[0].click(); await wait(1300); const set=(s,v)=>{const i=q(s);i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}))}; set('.bd-amt input','5'); all('.bd-ed .g-chips button')[0].click(); await wait(900); set('.bd-name','رسوم');`, run: `q('.bd-edacts .primary').click(); setTimeout(()=>q('.bd-lines .bs-x').click(),1300)` },
  // the day opens, the categories take its place, then they close
  date: { go: '/expenses/pending', run: `q('.pc-date').click(); setTimeout(()=>q('.pc-chip').click(),1000); setTimeout(()=>q('.pc-chip').click(),2000)` },
  // another category (so "remember" opens as the categories close), then the bank's message
  remember: { go: '/expenses/pending', before: `q('.pc-chip').click(); await wait(900);`, run: `all('.pc-cats button')[2].click(); setTimeout(()=>q('.pc-smstog').click(),1200); setTimeout(()=>q('.pc-smstog').click(),2400)` },
  tab: { go: '/expenses/home', run: `all('.xbar a.xi')[1].click(); setTimeout(()=>all('.xbar a.xi')[0].click(),1200)` },
  section: { go: '/expenses/home', run: `all('.tab')[0].click(); setTimeout(()=>all('.tab')[1].click(),1400)` },
  stats: { go: '/expenses/stats', before: `q('.g-use-hit').scrollIntoView({block:'center'}); await wait(300);`, run: `q('.g-use-hit').click(); setTimeout(()=>q('.g-use-hit').click(),1600)` },
};
const sc = SCENARIOS[name];
if (!sc) throw new Error('scenarios: ' + Object.keys(SCENARIOS).join(', '));

const ROOT = join(tmpdir(), 'msal2-motion');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const port = 9300 + Math.floor(Math.random() * 500);
const edge = spawn(EDGE, ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + join(ROOT, 'edge-' + port), '--no-first-run',
  '--window-size=375,812', 'about:blank'], { stdio: 'ignore' });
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
const shots = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id) { waiting.get(d.id)?.(d); waiting.delete(d.id); }
  if (d.method === 'Page.screencastFrame') {
    shots.push([d.params.metadata.timestamp * 1000, d.params.data]);
    send('Page.screencastFrameAck', { sessionId: d.params.sessionId });
  }
};
const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const HELP = `const q=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)], wait=ms=>new Promise(r=>setTimeout(r,ms));`;
const run = async (code) => {
  const r = await send('Runtime.evaluate', { expression: `(async()=>{${HELP}${code}})()`, awaitPromise: true, returnByValue: true });
  if (r.result.exceptionDetails) console.log('ERROR', r.result.exceptionDetails.exception?.description?.slice(0, 500));
  return r.result.result?.value;
};

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
await send('Page.navigate', { url: 'http://localhost:4200/login' });
await sleep(5000);
await run(`window.__mockGo='${sc.go}'; await import('/dev/mock-api.js?'+Date.now()); await wait(2500); __mock.delay=${Number(delay)}; ${sc.before ?? ''}`);
await send('Page.startScreencast', { format: 'jpeg', quality: 70, everyNthFrame: 1 });
await sleep(200);
const res = await run(`const t0=performance.now(), wall=Date.now(), out=[]; let last='', prev=0, longest=0, frames=0;
  const o=(s,p)=>{const e=q(s);return e?(+getComputedStyle(e,p).opacity).toFixed(2):'-'}, y=s=>{const e=q(s);return e?Math.round(e.getBoundingClientRect().top):'-'};
  const done=new Promise(r=>{const f=()=>{const t=Math.round(performance.now()-t0); frames++; longest=Math.max(longest,t-prev); prev=t; const c=q('.coin-flight'), m=document.documentElement.dataset.motion;
    const s=[location.pathname.split('/').pop(), 'cards '+(all('app-pending-card').map(e=>getComputedStyle(e).display==='none'?'gone':(+getComputedStyle(e).opacity).toFixed(2)+'@'+Math.round(e.getBoundingClientRect().top)).join()||'-'),
      c?'coin '+Math.round(c.getBoundingClientRect().left)+','+y('.coin-flight')+' o'+o('.coin-flight'):'coin -', m?m+' '+(+getComputedStyle(document.documentElement,'::view-transition-new(page)').opacity).toFixed(2):'-',
      'sheet '+y('.sheet')+' h'+(q('.sheet')?.offsetHeight??'-')+' o'+o('.sheet-body'), 'menu '+o('.who-menu'), 'strip '+o('app-day-strip'), 'hero '+y('.g-hero')+' daily '+y('.g-daily'), q('.g-hero-big')?.textContent||'-',
      'grow '+(q('.x-grow')?.offsetHeight??'-'), 'rows '+(all('li.x-row:not(.x-ghost *)').map(e=>Math.round(e.getBoundingClientRect().top)).join()||'-'), 'flying '+(q('.x-ghost .x-front')?Math.round(q('.x-ghost .x-front').getBoundingClientRect().left)+','+y('.x-ghost .x-front'):'-'), 'toast '+o('.toast'), 'thanks '+o('.gr-float')].join(' | ');
    if(s!==last){out.push(t+' '+s);last=s} t<4500?requestAnimationFrame(f):r()};requestAnimationFrame(f)});
  ${sc.run}; await done; return {wall,out,longest,frames};`);
await send('Page.stopScreencast');

const dir = join(ROOT, name);
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const files = shots.map(([t, d]) => [Math.round(t - res.wall), d]).filter(([ms]) => ms >= -50);
files.forEach(([ms, d]) => writeFileSync(join(dir, Math.max(0, ms) + '.jpg'), Buffer.from(d, 'base64')));
writeFileSync(join(dir, 'log.txt'), res.out.join('\n'));
const picked = at.split(',').map((t) => Math.max(0, files.filter(([ms]) => ms <= +t + 8).at(-1)?.[0] ?? files[0][0]));
writeFileSync(join(dir, 'sheet.html'), '<body style="margin:0;background:#888;display:grid;grid-template-columns:repeat(6,250px);gap:4px;font:14px sans-serif">'
  + picked.map((ms, i) => `<div>${at.split(',')[i]}ms<br><img width=250 src="${ms}.jpg"></div>`).join(''));

console.log('frames', res.frames, 'longest gap', res.longest + 'ms');
let shown = -99;
for (const line of res.out) if (parseInt(line) - shown >= 60) { console.log(line); shown = parseInt(line); }
console.log('frames in', dir);
// the frames side by side, as one picture
await send('Emulation.setDeviceMetricsOverride', { width: 1530, height: 1160, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: 'file:///' + join(dir, 'sheet.html').replace(/\\/g, '/') });
await sleep(1200);
writeFileSync(join(dir, 'sheet.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
// closes the whole browser: killing the first process would leave the others running
await Promise.race([send('Browser.close'), sleep(2000)]);
ws.close();
edge.kill();
