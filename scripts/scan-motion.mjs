// Looks for what is not smooth, everywhere in the app: it opens every screen and sheet in a hidden
// Edge, does what a person does in each, and reports whatever
//   JUMP: moved to its new place in one frame, instead of sliding there
//   POP : appeared or disappeared in one frame, instead of fading or sliding
// Needs `ng serve` on 4200; all data is the mock's (frontend/dev/mock-api.js).
//   node scripts/scan-motion.mjs [group, such as home or pending] [processor slowdown, 1 by default]
// For one motion in pictures, use measure-motion.mjs.
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [only = '', slow = '1'] = process.argv.slice(2);
const plus = `q('.xbar .fab').click()`;
const more = `all('.xbar .xi').at(-1).click()`;
const close = `q('.sheet-x').click()`;
const row = (t) => `${more}; await wait(1100); tap('${t}','.g-mrow')`;

/** A finger drags the first item of the budget to the right, and lets go */
const swipeRow = `await (async()=>{Element.prototype.setPointerCapture=()=>{}; const row=q('.b-group.open .row'), b=row.getBoundingClientRect(), y=b.top+b.height/2, x=b.left+60;
  const ev=(t,dx)=>row.dispatchEvent(new PointerEvent(t,{pointerId:7,pointerType:'touch',clientX:x+dx,clientY:y,bubbles:true}));
  ev('pointerdown',0); for(let i=1;i<=12;i++){ev('pointermove',11*i); await wait(14)} ev('pointerup',132);})()`;

/** Each group starts from a fresh page; [what it is, what to do] */
const GROUPS = {
  home: ['/expenses/home', [
    ['days strip opens', `q('.day-tog').click()`], ['another day', `all('app-day-strip button:not([disabled])').at(-2)?.click()`],
    ['a third day', `all('app-day-strip button:not([disabled])').at(-3)?.click()`], ['back to today', `all('app-day-strip button:not([disabled])').at(-1)?.click()`],
    ['days strip closes', `q('.day-tog').click()`], ['people menu opens', `q('.who').click()`], ['people menu closes', `q('.who').click()`],
    ['previous cycle', `q('[aria-label="الدورة السابقة"]').click()`], ['next cycle', `q('[aria-label="الدورة التالية"]').click()`],
    ['skip asks', `tap('تخط')`], ['the difference goes', `q('.sheet .primary').click()`]]],
  entry: ['/expenses/home', [
    ['sheet opens', plus], ['amount', `all('.es-key')[1].click()`], ['save too early', `q('.g-save').click()`], ['category', `tap('أكل','.es-cats button')`],
    ['another category', `tap('قهوة','.es-cats button')`], ['first category', `tap('أكل','.es-cats button')`], ['suggestion', `q('.es-sugg button').click()`],
    ['detail opens', `q('.df-add').click()`], ['detail closes', `q('.df-x').click()`], ['a name with details', `tap('Apple','.es-sugg button')`],
    ['detail opens with picks', `q('.df-add').click()`], ['a pick', `q('.df-chips button').click()`], ['closes again', `q('.df-x').click()`],
    ['days open', `q('.sheet').scrollTop=0; await wait(250); mark(); q('.es-datechip').click()`], ['yesterday', `tap('أمس','.es-dates button')`], ['days close', `q('.es-datechip').click()`],
    ['typing starts (the keypad goes at once, under the rising keyboard)', `q('.es-name').dispatchEvent(new Event('focus'))`], ['typing ends', `q('.es-name').dispatchEvent(new Event('blur'))`],
    ['income', `tap('دخل','.seg-b')`], ['expense', `tap('مصروف','.seg-b')`], ['sheet closes', close]]],
  entries: ['/expenses/entries', [
    ['filter opens', `q('.x-filter').click()`], ['one category', `all('.g-col .g-fchip')[2].click()`], ['all', `all('.g-col .g-fchip')[0].click()`],
    ['filter closes', `q('.x-filter').click()`], ['previous cycle', `q('[aria-label="الدورة السابقة"]').click()`], ['next cycle', `q('[aria-label="الدورة التالية"]').click()`], ['search', `type('input[type=search]','قهوة')`], ['search cleared', `type('input[type=search]','')`],
    ['entry opens', `(q('li.x-row .x-front')??q('li.x-row')).click()`], ['entry closes', close]]],
  stats: ['/expenses/stats', [
    ['a category opens', `const b=all('.g-use-hit')[1]; b.scrollIntoView({block:'center'}); await wait(250); mark(); b.click()`],
    ['another takes its place', `all('.g-use-hit')[2].click()`], ['it closes', `all('.g-use-hit')[2].click()`]]],
  pending: ['/expenses/pending', [
    ['categories open', `q('.pc-chip').click()`], ['day instead', `q('.pc-date').click()`], ['yesterday', `tap('أمس','.pc-dates button')`],
    ['categories', `q('.pc-chip').click()`], ['another category', `all('.pc-cats button')[2].click()`], ['message opens', `q('.pc-smstog').click()`],
    ['message closes', `q('.pc-smstog').click()`], ['detail opens', `q('.df-add').click()`], ['detail closes', `q('.df-x').click()`], ['approve too early', `q('.pc-acts .primary').click()`],
    ['ignore', `all('.pc-acts .g-btn')[1].click()`], ['skip asks', `tap('تخط')`], ['the difference goes', `q('.sheet .primary').click()`]]],
  diff: ['/expenses/home', [
    ['sheet opens', `tap('سجّل الفرق')`], ['part of the amount', `type('.bd-amt input','5')`], ['category', `all('.bd-ed .g-chips button')[0].click()`],
    ['suggestion or name', `type('.bd-name','رسوم')`], ['add the first', `q('.bd-edacts .primary').click()`], ['category again', `all('.bd-ed .g-chips button')[1].click()`],
    ['name', `type('.bd-name','قهوة')`], ['add the rest', `q('.bd-edacts .primary').click()`], ['remove one', `q('.bd-lines .bs-x').click()`],
    ['edit one', `q('.bd-line')?.click()`], ['back', `all('.bd-edacts .g-btn')[1]?.click()`], ['the rest later', `q('.bd-later').click()`]]],
  // B-26: a skipped difference seems to have left the bank
  gone: ['/expenses/home', [
    ['skip asks', `tap('تخط')`], ['the question takes the place of the difference', `__mock.skippedGone='-1000.00'; q('.sheet .primary').click()`],
    ['"still there": the difference takes its place', `all('.bd-gone button')[1].click()`]]],
  budget: ['/budget', [
    ['group folds', `all('.b-chev')[0].click()`], ['group opens', `all('.b-chev')[0].click()`], ['another group', `all('.b-chev')[1].click()`],
    ['tools open', `q('.b-tools').click()`], ['tools close', `q('.b-tools').click()`], ['item done', `q('.row .toggle').click()`],
    ['item added', `if(!q('.b-group.open')) all('.b-chev')[0].click(); await wait(700); mark(); q('.b-group.open .add-row-btn').click()`],
    ['item deleted', `all('.b-group.open .row .x-vh button').at(-1).click()`], ['it is brought back', `q('.t-act')?.click()`], ['a filled item is dragged away', swipeRow], ['brought back', `q('.t-act').click()`], ['group added', `q('.b-addgroup').click()`]]],
  more: ['/expenses/home', [
    ['menu opens', more], ['accounts', `tap('الحسابات','.g-mrow')`], ['closes', close], ['categories', row('الفئات')], ['closes ', close],
    ['deleted', row('المحذوفات')], ['closes  ', close], ['cycle', row('تعديل الدورة')], ['closes   ', close], ['receipt', row('الإيصال')], ['closes    ', close]]],
  lists: ['/expenses/home', [
    ['categories', row('الفئات')], ['one moves down', `all('.m-row .ab')[1].click()`], ['closes', close],
    ['deleted, with two', `__mock.trash=__mock.entries.slice(0,2); ${row('المحذوفات')}`], ['one comes back', `tap('استعادة','.m-row .chip')`], ['closes ', close],
    ['paste', `${plus}; await wait(1200); mark(); tap('الصق رسالة البنك')`], ['sent empty', `type('.ps-text',''); q('.ps-go').click()`], ['written', `type('.ps-text','x')`], ['closes  ', close]]],
  settings: ['/expenses/home', [
    ['settings open', row('البيانات والإعدادات')], ['reminder', `all('.st-switch').at(-1).click()`],
    ['older versions open', `const s=q('.av-old summary'); s.scrollIntoView({block:'center'}); await wait(250); mark(); s.click()`],
    ['older versions close', `q('.av-old summary').click()`]]],
  bank: ['/expenses/home', [
    ['bank sheet', `${row('البيانات والإعدادات')}; await wait(1100); mark(); tap('رسائل البنك','.st-row')`], ['link form', `tap('ربط حساب آخر','.st-row')`],
    ['word form', `const b=q('.bs-add'); b.scrollIntoView({block:'center'}); await wait(250); mark(); b.click()`],
    ['word form moves', `all('.bs-add')[1]?.click()`], ['word form closes', `q('.bs-form-in .bs-x').click()`],
    ['word deleted', `q('.bs-kw button').click()`]]],
};

const port = 9300 + Math.floor(Math.random() * 500);
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--remote-debugging-port=' + port,
  '--user-data-dir=' + join(tmpdir(), 'msal2-motion', 'edge-' + port), '--no-first-run', '--window-size=375,812', 'about:blank'], { stdio: 'ignore' });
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
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id) { waiting.get(d.id)?.(d); waiting.delete(d.id); }
};
const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });

/** Runs in the page: follows what is on screen, frame by frame, from mark() */
const HELP = `
const q=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)], wait=ms=>new Promise(r=>setTimeout(r,ms));
const tap=(t,s='button,a')=>{const b=all(s).find(b=>b.textContent.includes(t)&&b.offsetParent); if(!b) throw new Error('nothing says '+t); b.click()};
const type=(s,v)=>{const i=q(s); i.value=v; i.dispatchEvent(new Event('input',{bubbles:true}))};
const seen=new Map(), jumps=new Map(), pops=new Map(); let t0=0, run=0, stage=null, longest=0, prev=0, frames=0;
const label=e=>(e.className&&typeof e.className==='string'?'.'+e.className.trim().split(/\\s+/)[0]:e.tagName.toLowerCase())+(e.textContent.trim()?' "'+e.textContent.trim().replace(/\\s+/g,' ').slice(0,18)+'"':'');
const KIND=new WeakMap();
const solid=e=>{let k=KIND.get(e); if(k===undefined){const c=getComputedStyle(e); k=/INPUT|SELECT|IMG/.test(e.tagName)||[...e.childNodes].some(n=>n.nodeType===3&&n.data.trim())||(c.backgroundColor!=='rgba(0, 0, 0, 0)'||c.backgroundImage!=='none'); KIND.set(e,k)} return k};
const opacity=e=>{let o=1; for(let p=e;p&&p!==document.documentElement;p=p.parentElement){const c=getComputedStyle(p); if(c.visibility==='hidden'||c.display==='none') return 0; o*=+c.opacity} return o};
const inside=(e,set)=>{for(let p=e;p;p=p.parentElement) if(set.has(p)) return true; return false};
const clipped=(e,r)=>{for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement){if(getComputedStyle(p).overflowY!=='visible'){const b=p.getBoundingClientRect(); if(r.bottom<=b.top+1||r.top>=b.bottom-1||r.right<=b.left+1||r.left>=b.right-1) return true}} return false};
const add=(m,t,e)=>{const l=m.get(t)??[]; l.push(e); m.set(t,l)};
const mark=()=>{seen.clear(); jumps.clear(); pops.clear(); t0=performance.now(); prev=0; longest=0; frames=0; step(true,++run)};
function step(first,mine){
  if(mine!==run) return;
  const t=Math.round(performance.now()-t0); frames++; if(!first) longest=Math.max(longest,t-prev); prev=t;
  const vt=!!document.documentElement.dataset.motion;
  const moving=new Set(document.getAnimations().filter(a=>a.playState==='running'||a.playState==='paused').map(a=>a.effect?.target).filter(Boolean));
  const root=q('.sheet')??q('app-shell')??document.body;
  // a sheet that opens or closes changes what is followed: its own slide is not a pop
  if(stage!==root){stage=root; seen.clear(); first=first||'stage'}
  const edge=r=>r.top>innerHeight-60||r.bottom<70||r.left>innerWidth-30||r.right<30;
  const now=new Set();
  for(const e of root.querySelectorAll('*')){
    if(e.closest('.xbg,.xbar,.toast-host,.coin-flight,#boot,.gr-float,.pc-out,.x-out,.x-ghost,.sheet>[inert],.cyc-t,svg *')||!solid(e)) continue;
    const r=e.getBoundingClientRect(); if(!r.width||!r.height||r.bottom<0||r.top>innerHeight||r.right<0||r.left>innerWidth) {const s=seen.get(e); if(s) seen.delete(e); continue}
    now.add(e); const s=seen.get(e);
    if(!s){ seen.set(e,{y:r.top,x:r.left,h:r.height,d:0,m:moving.has(e)||inside(e,moving)}); if(!first&&!vt&&!edge(r)&&opacity(e)>.6&&!clipped(e,r)) add(pops,t,'+'+label(e)); continue}
    const d=r.top-s.y, dx=r.left-s.x;
    if(!vt&&Math.abs(d)>11&&Math.abs(s.d)<1.5&&opacity(e)>.3&&!s.jump){ s.jump={t,d,n:0,more:0}; }
    else if(s.jump){ s.jump.more+=Math.abs(d); if(++s.jump.n===4){ if(s.jump.more<Math.abs(s.jump.d)/2) add(jumps,s.jump.t,label(e)+' '+Math.round(s.jump.d)+'px'); s.jump=null } }
    s.y=r.top; s.x=r.left; s.d=d; s.h=r.height; s.m=moving.has(e)||inside(e,moving); s.o=s.m?opacity(e):1;
  }
  for(const [e,s] of seen) if(!now.has(e)){ seen.delete(e); if(!vt&&!first&&!q('.pc-out,.x-ghost,.x-out,.sheet>[inert]')&&(s.o??1)>.45&&s.y<innerHeight-60&&s.y+s.h>70) add(pops,t,'-'+label(e)) }
  requestAnimationFrame(()=>step(false,mine));
}
const report=()=>{run++; const f=m=>[...m].map(([t,l])=>t+'ms '+l.length+'x '+l.slice(0,4).join(', ')); return {jumps:f(jumps),pops:f(pops),longest,frames}};
Object.assign(window,{q,all,wait,tap,type,mark,report});`;
const run = async (code) => {
  const r = await send('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true });
  return r.result.exceptionDetails ? { error: r.result.exceptionDetails.exception?.description?.split('\n')[0] } : r.result.result?.value;
};

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
let found = 0;
for (const [group, [go, steps]] of Object.entries(GROUPS)) {
  if (only && !only.split(',').includes(group)) continue;
  await send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await send('Page.navigate', { url: 'http://localhost:4200/login' });
  await sleep(4500);
  await run(`window.__mockGo='${go}'; await import('/dev/mock-api.js?'+Date.now()); await new Promise(r=>setTimeout(r,2500)); __mock.delay=200;`);
  await run(HELP);
  await send('Emulation.setCPUThrottlingRate', { rate: Number(slow) });
  console.log('== ' + group);
  for (const [name, code] of steps) {
    const r = await run(`mark(); await wait(60); ${code}; await wait(1500); return report();`);
    if (r?.error) { console.log('  ?', name, '-', r.error); continue; }
    const bad = r.jumps.length + r.pops.length;
    found += bad;
    console.log(' ', bad ? '✗' : '✓', name, `(longest frame ${r.longest}ms)`);
    r.jumps.slice(0, 4).forEach((l) => console.log('      JUMP', l));
    r.pops.slice(0, 4).forEach((l) => console.log('      POP ', l));
  }
}
console.log(found ? found + ' not smooth' : 'all smooth');
await Promise.race([send('Browser.close'), sleep(2000)]);
ws.close();
edge.kill();
