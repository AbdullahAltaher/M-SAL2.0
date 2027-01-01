// Fake API and session for trying screens in the browser without signing in (development only).
// Served by `ng serve` at /dev/mock-api.js (angular.json, development config); never in the build.
// All data is made up: the repository is public.
//
// Use, on http://localhost:4200/login, with the browser tool's javascript_exec:
//   window.__mockGo = '/expenses/pending'; await import('/dev/mock-api.js?' + Date.now())
// It swaps window.fetch for http://localhost:8080/api/v1 (Angular uses fetch, not XHR), fakes the
// session and opens __mockGo (default /expenses/home). A reload loses it: run it again.
// State to read or change in tests: window.__mock (pending, settings, entries, last = last body sent).
// Unknown paths answer 404 and log "mock: unmocked" in the console: add them here when needed.

const API = 'http://localhost:8080/api/v1';
const B = 'b1', A = 'a1', TODAY = '2026-11-08';
const cat = (id, code, name, emoji, i) => ({ id, code, name, emoji, isHidden: false, sortOrder: i, version: 0 });
const categories = [
  ['c-food', 'cat_food', 'أكل ومطاعم', '🍔'], ['c-groc', 'cat_grocery', 'بقالة', '🛒'], ['c-fuel', 'cat_fuel', 'بنزين ومواصلات', '⛽'],
  ['c-coffee', 'cat_coffee', 'قهوة وكافيهات', '☕'], ['c-shop', 'cat_shopping', 'ملابس وتسوق', '🛍️'], ['c-health', 'cat_health', 'صحة', '💊'],
  ['c-charity', 'cat_charity', 'تبرعات وصدقة', '🤝'], ['c-other', 'cat_other', 'أخرى', '📦'],
].map(([id, code, name, emoji], i) => cat(id, code, name, emoji, i));
const sms = (amount, merchant, city = 'Du bai') => 'Transaction of AED ' + amount + ' debited from your a/c *987 at '
  + (merchant + ' '.repeat(22)).slice(0, 22) + ' ' + city + ' AE. Avl Bal is AED 4321.00';
const entry = (id, amount, name, categoryId, entryDate, type = 'EXPENSE', detail = '') => ({
  id, type, amount, name, detail, categoryId, entryDate, accountId: A, createdAt: entryDate + 'T08:00:00Z', updatedAt: entryDate + 'T08:00:00Z', version: 0,
});

const mock = window.__mock = {
  entries: [entry('e1', '18.00', 'قهوة', 'c-coffee', TODAY), entry('e2', '64.25', 'بقالة الأسبوع', 'c-groc', '2026-11-07'),
    entry('e3', '120.00', 'بنزين', 'c-fuel', '2026-11-05'),
    // one description, told apart by its detail (D-60)
    entry('e4', '9.00', 'فواتير Apple', 'c-food', '2026-11-04', 'EXPENSE', 'Insta Plus'), entry('e5', '7.50', 'فواتير Apple', 'c-food', '2026-11-03', 'EXPENSE', 'Snap Plus'),
    entry('e6', '4.00', 'فواتير Apple', 'c-food', '2026-11-02')],
  pending: [
    { id: 'p1', accountId: A, amount: '12.00', merchant: 'BLUE FALCON CAFETERIA', categoryId: 'c-food', askEachTime: false,
      receivedAt: TODAY + 'T05:42:00Z', entryDate: TODAY, smsText: sms('12.00', 'BLUE FALCON CAFETERIA') },
    { id: 'p2', accountId: A, amount: '45.50', merchant: 'FASTBITE DELIVERY', categoryId: null, askEachTime: true,
      receivedAt: TODAY + 'T03:15:00Z', entryDate: TODAY, smsText: sms('45.50', 'FASTBITE DELIVERY', '+10000000000') },
    { id: 'p3', accountId: A, amount: '1250.00', merchant: 'DESERT FURNITURE', categoryId: null, askEachTime: false,
      receivedAt: '2026-11-07T17:03:00Z', entryDate: '2026-11-07', smsText: sms('1,250.00', 'DESERT FURNITURE', 'Sh arjah') },
  ],
  settings: {
    links: [{ suffix: '987', accountId: A, accountName: 'مصاريفي', archived: false, budgetId: B, budgetName: 'سارة' }],
    token: { hint: 'x7Qa', createdAt: '2026-11-07T04:00:00Z', lastUsedAt: TODAY + 'T05:42:00Z' },
    keywords: [{ id: 'k1', budgetId: B, keyword: 'CAFETERIA', categoryId: 'c-food' }, { id: 'k2', budgetId: B, keyword: 'CAFE', categoryId: 'c-coffee' },
      { id: 'k3', budgetId: B, keyword: 'CHARITY', categoryId: 'c-charity' }, { id: 'k4', budgetId: B, keyword: 'FASTBITE', categoryId: null }],
  },
  last: null,
  // The bank against the app (B-24): set to null for none
  bankBalance: { bank: '1747.50', app: '1759.50', diff: '12.00', cycleStart: '2026-11-01' },
  /** '-1000.00' shows "ما عاد نحسب الـ 1,000 اللي تخطيتها" (B-26) */
  skippedGone: null,
  // The budget's groups and items (made-up names and amounts)
  groups: [
    { id: 'g1', title: 'الالتزامات', sortOrder: 0, version: 0, items: [
      { id: 'i1', name: 'الإيجار', amount: '3500.00', isApprox: false, isDone: true, sortOrder: 0, version: 0 },
      { id: 'i2', name: 'الإنترنت', amount: '299.00', isApprox: false, isDone: false, sortOrder: 1, version: 0 }] },
    { id: 'g2', title: 'المصاريف', sortOrder: 1, version: 0, items: [
      { id: 'i3', name: 'أكل', amount: '1500.00', isApprox: true, isDone: false, sortOrder: 0, version: 0 },
      { id: 'i4', name: 'بنزين', amount: '400.00', isApprox: false, isDone: false, sortOrder: 1, version: 0 }] },
  ],
};
let budgetVersion = 0;
let nextId = 100;
// The totals the server would send: each group's sum, and what is left of the salary after it
const withTotals = () => {
  let left = 9000;
  return mock.groups.map((g) => {
    const sub = g.items.reduce((s, i) => s + Number(i.amount || 0), 0);
    left -= sub;
    const approx = g.items.some((i) => i.isApprox);
    return { ...g, totals: { subtotal: sub.toFixed(2), subtotalApprox: approx, balanceAfter: left.toFixed(2), balanceApprox: approx } };
  });
};
const budgetBody = () => ({ id: B, name: 'سارة', monthLabel: 'نوفمبر', salaryLabel: 'الراتب', salary: { amount: '9000.00', isApprox: false },
  groups: withTotals(), totals: { final: withTotals().at(-1)?.totals.balanceAfter ?? '9000.00', finalApprox: false }, lastAccountId: A, version: budgetVersion });
const findItem = (id) => mock.groups.flatMap((g) => g.items).find((i) => i.id === id);

const summary = {
  start: '2026-11-01', lastDay: null, open: true, allowance: '3000.00', extra: '0.00', budget: '3000.00', spent: '1240.50',
  remaining: '1759.50', spentToday: '18.00', progress: 0.41, daysElapsed: 8, totalDays: 30, daysLeft: 23, startOfToday: '1777.50',
  todayBudget: '77.28', canSpendToday: '59.28', overToday: '0.00', tomorrow: '76.50', dailyAverage: '155.06', over: false, entryCount: 23,
};
// An expense added changes the figures, so the numbers have somewhere to count to
const spend = (e) => {
  const by = (key, n) => (summary[key] = (Number(summary[key]) + n).toFixed(2));
  const n = e.type === 'EXPENSE' ? Number(e.amount) : 0;
  by('spent', n); by('remaining', -n); by('spentToday', n); by('canSpendToday', -n);
  summary.progress = Number(summary.spent) / Number(summary.budget);
};
const cycle = { id: 'cy1', startDate: '2026-11-01', expectedNextSalaryDate: '2026-12-01', lastDay: null, isOpen: true };
// an earlier, closed cycle, to try the cycle arrows (?cycle=cy0)
const cycle0 = { id: 'cy0', startDate: '2026-10-01', expectedNextSalaryDate: '2026-11-01', lastDay: '2026-10-31', isOpen: false };
const summary0 = { ...summary, remaining: '412.75', spent: '2587.25', progress: 0.86, daysElapsed: 31, daysLeft: 0, dailyAverage: '83.46', entryCount: 41 };
const me = {
  id: 'u1', email: 'sara@example.test', displayName: 'سارة', timeZone: 'Asia/Dubai', today: TODAY, roles: ['USER', 'ADMIN'],
  services: Object.fromEntries(['000', '001', '002', '003', '004', '005', '006', '007', '008', '009', '011']
    .map((n) => ['SRV-' + n, { read: true, write: true }])),
  lastBudgetId: B, exportReminder: { due: false, days: 1, never: false }, dailyReminderTime: null, bankSmsPush: true, pushPublicKey: null, version: 1,
};
// The server's order (EntryDays.NEWEST_FIRST), and its search by name or category
const order = (e) => [e.entryDate, e.createdAt, e.id].join(' ');
const newest = (list) => [...list].sort((a, b) => (order(a) < order(b) ? 1 : -1));
const matching = (url) => {
  const p = new URL(url).searchParams;
  const q = (p.get('q') ?? '').trim();
  return mock.entries.filter((e) => (!p.get('categoryId') || e.categoryId === p.get('categoryId'))
    && (!q || e.name.includes(q) || e.detail.includes(q) || categories.find((c) => c.id === e.categoryId)?.name.includes(q)));
};
const days = (url) => [...new Set(matching(url).map((e) => e.entryDate))].sort().reverse().map((date) => {
  const list = newest(matching(url).filter((e) => e.entryDate === date));
  const sum = (t) => list.filter((e) => e.type === t).reduce((s, e) => s + Number(e.amount), 0).toFixed(2);
  return { date, spent: sum('EXPENSE'), extra: sum('INCOME'), entries: list };
});

const json = (body, status = 200) => new Response(body === undefined ? null : JSON.stringify(body),
  { status, headers: { 'Content-Type': 'application/json' } });
const routes = [
  ['GET', /^\/me$/, () => me],
  ['GET', /^\/budgets$/, () => [{ id: B, name: 'سارة', monthLabel: 'نوفمبر', sortOrder: 0, version: 0 }]],
  ['GET', /^\/budgets\/b1$/, () => budgetBody()],
  ['PATCH', /^\/budgets\/b1$/, () => { budgetVersion++; return budgetBody(); }],
  ['POST', /^\/budgets\/b1\/groups$/, (url, data) => {
    const g = { id: 'g' + nextId++, title: data?.title ?? '', sortOrder: mock.groups.length, version: 0, items: [] };
    mock.groups.push(g);
    return [withTotals().find((x) => x.id === g.id), 201];
  }],
  ['PATCH', /^\/budget-groups\/(\w+)$/, (url, data, m) => {
    const g = mock.groups.find((x) => x.id === m[1]);
    Object.assign(g, data, { version: g.version + 1 });
    return withTotals().find((x) => x.id === g.id);
  }],
  ['DELETE', /^\/budget-groups\/(\w+)$/, (url, data, m) => { mock.groups = mock.groups.filter((g) => g.id !== m[1]); return [undefined, 204]; }],
  ['POST', /^\/budget-groups\/(\w+)\/items$/, (url, data, m) => {
    const g = mock.groups.find((x) => x.id === m[1]);
    const item = { id: 'i' + nextId++, name: '', amount: null, isApprox: false, isDone: false, sortOrder: g.items.length, version: 0 };
    g.items.push(item);
    return [item, 201];
  }],
  ['PATCH', /^\/budget-items\/(\w+)$/, (url, data, m) => {
    const item = findItem(m[1]);
    Object.assign(item, data, { version: item.version + 1 });
    return item;
  }],
  ['DELETE', /^\/budget-items\/(\w+)$/, (url, data, m) => {
    mock.groups.forEach((g) => (g.items = g.items.filter((i) => i.id !== m[1])));
    return [undefined, 204];
  }],
  ['GET', /\/accounts$/, () => [{ id: A, name: 'مصاريفي', isArchived: false, sortOrder: 0, version: 0 }]],
  ['GET', /\/categories$/, () => [...categories]],
  ['PUT', /\/categories\/order$/, (url, data) => { const ids = data.ids ?? data.categoryIds ?? data; categories.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); return [...categories]; }],
  ['GET', /\/home$/, (url) => ({ today: TODAY, account: { id: A, name: 'مصاريفي' }, activeAccounts: [{ id: A, name: 'مصاريفي' }], cycleKeys: ['cy0', 'cy1'],
    selected: url.includes('cycle=cy0') ? { key: 'cy0', cycle: cycle0, summary: summary0, noCycleTotal: null } : { key: 'cy1', cycle, summary, noCycleTotal: null }, recent: newest(mock.entries).slice(0, 5), pendingCount: mock.pending.length, pendingTotal: mock.pending.length,
    bankBalance: mock.bankBalance, skippedGone: mock.skippedGone })],
  ['GET', /\/entries\/quick$/, () => ({ shortcuts: [], categoryOrder: ['c-food', 'c-coffee', 'c-groc'] })],
  ['GET', /\/entries\/suggestions$/, (url) => ({ details: url.includes('c-food') ? [{ name: 'فواتير Apple', details: ['Insta Plus', 'Snap Plus'] }] : [],
    suggestions: url.includes('c-food') ? ['غداء', 'فواتير Apple', 'عشاء', 'ريوق'] : url.includes('c-coffee') ? ['قهوة'] : [] })],
  ['GET', /\/entries\/deleted$/, () => [...(mock.trash ?? [])]],
  ['GET', /\/entries\/last-expense$/, () => undefined],
  ['GET', /\/accounts\/a1\/entries$/, (url) => ({ days: days(url) })],
  ['GET', /\/cycles$/, () => ({ cycles: [{ ...cycle, allowance: '3000.00', version: 0 }] })],
  ['GET', /\/stats$/, () => ({ total: '1240.50', dailyAverage: '155.06', count: 23, extra: '0.00',
    categories: [{ categoryId: 'c-food', total: '20.50', pct: 2, previous: '0.00', delta: '20.50', kind: 'NEW' }, { categoryId: 'c-groc', total: '640.25', pct: 52, previous: '820.00', delta: '-179.75', kind: 'DOWN' }, { categoryId: 'c-fuel', total: '360.00', pct: 29, previous: '360.00', delta: '0.00', kind: null }, { categoryId: 'c-coffee', total: '160.25', pct: 13, previous: '95.00', delta: '65.25', kind: 'UP' },
      { categoryId: 'c-charity', total: '80.00', pct: 6, previous: '0.00', delta: '80.00', kind: 'NEW' }],
    lastDays: [{ date: TODAY, total: '18.00' }], trend: [['06', 2100], ['07', 1950], ['08', 2240], ['09', 1880], ['10', 2050], ['11', 1240.5]].map(([m, t]) => ({ cycleId: 'cy' + m, start: '2026-' + m + '-01', total: t.toFixed(2) })),
    changes: [{ categoryId: 'c-groc', current: '640.25', previous: '820.00', delta: '-179.75', kind: 'DOWN' }, { categoryId: 'c-charity', current: '80.00', previous: '0.00', delta: '80.00', kind: 'NEW' },
      { categoryId: 'c-coffee', current: '160.25', previous: '95.00', delta: '65.25', kind: 'UP' }],
    // the same days of both cycles (D-55); __mock.stats overrides any of it, such as { comparedDays: null, running: false }
    hasPreviousCycle: true, comparedDays: 8, running: true, ...mock.stats })],
  ['POST', /^\/budgets\/b1\/entries$/, (url, data) => {
    const e = { ...entry('e' + Date.now(), Number(data.amount).toFixed(2), data.name, data.categoryId, data.entryDate, data.type, data.detail), cycleKey: 'cy1' };
    mock.entries.unshift(e);
    spend(e);
    return [e, 201];
  }],
  ['GET', /\/pending-entries$/, () => mock.pending],
  ['POST', /^\/pending-entries\/(\w+)\/approve$/, (url, data, m) => {
    if (mock.failNext) { mock.failNext = false; return [{ code: 'SYS-E001', message: 'صار خطأ، حاول مرة ثانية.', details: [] }, 500]; }
    const p = mock.pending.find((x) => x.id === m[1]);
    mock.pending = mock.pending.filter((x) => x.id !== m[1]);
    const e = { ...entry('e' + Date.now(), p.amount, data.name, data.categoryId, data.entryDate ?? p.entryDate, 'EXPENSE', data.detail), cycleKey: 'cy1' };
    mock.entries.unshift(e);
    spend(e);
    return [e, 201];
  }],
  ['PATCH', /^\/entries\/(\w+)$/, (url, data, m) => {
    const e = mock.entries.find((x) => x.id === m[1]);
    if (!e) return [{ code: 'SYS-E004', message: 'العنصر غير موجود.', details: [] }, 404];
    Object.assign(e, data, { amount: Number(data.amount ?? e.amount).toFixed(2), version: e.version + 1 });
    return { ...e, cycleKey: 'cy1' };
  }],
  ['DELETE', /^\/entries\/(\w+)$/, (url, data, m) => {
    const e = mock.entries.find((x) => x.id === m[1]);
    if (mock.failNext) { mock.failNext = false; return [{ code: 'SYS-E001', message: 'صار خطأ، حاول مرة ثانية.', details: [] }, 500]; }
    if (!e) return [{ code: 'SYS-E004', message: 'العنصر غير موجود.', details: [] }, 404];
    mock.trash = [...(mock.trash ?? []), e];
    mock.entries = mock.entries.filter((x) => x.id !== m[1]);
    return [undefined, 204];
  }],
  ['POST', /^\/entries\/(\w+)\/duplicate$/, (url, data, m) => {
    const of = mock.entries.find((x) => x.id === m[1]);
    if (!of || mock.failNext) { mock.failNext = false; return [{ code: 'SYS-E001', message: 'صار خطأ، حاول مرة ثانية.', details: [] }, 500]; }
    const e = { ...entry('e' + Date.now(), of.amount, of.name, of.categoryId, TODAY, of.type, of.detail), cycleKey: 'cy1', createdAt: new Date().toISOString() };
    mock.entries = [e, ...mock.entries];
    return [e, 201];
  }],
  ['DELETE', /^\/entries\/(\w+)\/permanent$/, (url, data, m) => { mock.entries = mock.entries.filter((x) => x.id !== m[1]); return [undefined, 204]; }],
  ['POST', /^\/entries\/(\w+)\/restore$/, (url, data, m) => {
    const e = (mock.trash ?? []).find((x) => x.id === m[1]);
    if (e) mock.entries = [...mock.entries, e].sort((a, b) => b.entryDate.localeCompare(a.entryDate));
    return e;
  }],
  ['DELETE', /^\/pending-entries\/(\w+)$/, (url, data, m) => { mock.pending = mock.pending.filter((x) => x.id !== m[1]); return [undefined, 204]; }],
  // A pasted bank message (B-23): the real server parses it and uses the user's words; here, a
  // grocery card for any text with "a/c", else the server's "not a debit" answer
  ['POST', /^\/sms\/paste$/, (url, data) => {
    if (!/a\/c/i.test(data?.text ?? '')) return { status: 'IGNORED', message: 'ليست رسالة خصم' };
    const amount = Number((/AED\s*([\d,.]+)/i.exec(data.text)?.[1] ?? '1').replace(/,/g, '')).toFixed(2);
    mock.pending.unshift({ id: 'p' + Date.now(), accountId: A, amount, merchant: 'FESCO SUPERMARKET LLC', categoryId: 'c-groc',
      askEachTime: false, receivedAt: new Date().toISOString(), entryDate: TODAY, smsText: data.text });
    return { status: 'PENDING', message: 'طلب جديد: ' + amount + ' د.إ\nمن \u2066PALM GROCERY\u2069 · بقالة' };
  }],
  ['POST', /^\/accounts\/a1\/bank-balance\/settle$/, (url, data) => {
    if (!mock.bankBalance || data.diff !== mock.bankBalance.diff) return [{ code: 'SRV-011-E005', message: 'تغيّر الفرق عن البنك. افتحه من جديد.', details: [] }, 409];
    const type = Number(data.diff) > 0 ? 'EXPENSE' : 'INCOME';
    const made = data.lines.map((l, i) => ({ ...entry('e' + Date.now() + i, l.amount, l.name, l.categoryId, l.entryDate, type), cycleKey: 'cy1' }));
    mock.entries.unshift(...made);
    // a part recorded leaves the rest as the difference (B-25)
    const b = mock.bankBalance, sum = data.lines.reduce((s, l) => s + Number(l.amount), 0);
    const left = (Math.sign(b.diff) * (Math.abs(b.diff) - sum)).toFixed(2);
    mock.bankBalance = Number(left) ? { ...b, app: (Number(b.bank) + Number(left)).toFixed(2), diff: left } : null;
    return [{ entries: made, balance: mock.bankBalance }, 201];
  }],
  ['POST', /^\/accounts\/a1\/bank-balance\/skipped$/, (url, data) => {
    const gone = Number(mock.skippedGone);
    mock.skippedGone = null;
    if (data.stillThere) mock.bankBalance = { bank: '1759.50', app: (1759.5 - gone).toFixed(2), diff: (-gone).toFixed(2), cycleStart: '2026-11-01' };
    return { balance: mock.bankBalance };
  }],
  ['POST', /^\/accounts\/a1\/bank-balance\/skip$/, (url, data) => {
    if (!mock.bankBalance || data.diff !== mock.bankBalance.diff) return [{ code: 'SRV-011-E005', message: 'تغيّر الفرق عن البنك. افتحه من جديد.', details: [] }, 409];
    mock.bankBalance = null;
    return [undefined, 204];
  }],
  ['GET', /^\/sms\/settings$/, () => mock.settings],
  ['POST', /^\/sms\/token$/, () => {
    const token = 'msal_FAKEfakeFAKEfakeFAKEfakeFAKE1234';
    mock.settings.token = { hint: token.slice(-4), createdAt: new Date().toISOString(), lastUsedAt: null };
    return [{ token, hint: token.slice(-4), createdAt: mock.settings.token.createdAt }, 201];
  }],
  ['DELETE', /^\/sms\/token$/, () => { mock.settings.token = null; return [undefined, 204]; }],
  ['PUT', /^\/sms\/links\/(\d{3,6})$/, (url, data, m) => {
    mock.settings.links = mock.settings.links.filter((l) => l.suffix !== m[1])
      .concat([{ suffix: m[1], accountId: data.accountId, accountName: 'مصاريفي', archived: false, budgetId: B, budgetName: 'سارة' }]);
    return [undefined, 204];
  }],
  ['DELETE', /^\/sms\/links\/(\d+)$/, (url, data, m) => { mock.settings.links = mock.settings.links.filter((l) => l.suffix !== m[1]); return [undefined, 204]; }],
  ['POST', /\/merchant-keywords$/, (url, data) => {
    const keyword = String(data.keyword ?? '').toUpperCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!keyword) return [{ code: 'SRV-011-E002', message: 'اكتب كلمة.', details: [] }, 400];
    const row = { id: 'k' + Date.now(), budgetId: B, keyword, categoryId: data.categoryId };
    mock.settings.keywords = mock.settings.keywords.filter((k) => k.keyword !== keyword).concat([row]);
    return [row, 201];
  }],
  ['DELETE', /^\/merchant-keywords\/(\w+)$/, (url, data, m) => { mock.settings.keywords = mock.settings.keywords.filter((k) => k.id !== m[1]); return [undefined, 204]; }],
  ['GET', /^\/imports$/, () => []],
];

const realFetch = window.__realFetch || window.fetch;
window.__realFetch = realFetch;
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input.url;
  if (!url.startsWith(API)) return realFetch(input, init);
  const method = (init?.method || (typeof input === 'string' ? 'GET' : input.method) || 'GET').toUpperCase();
  const path = url.slice(API.length).split('?')[0];
  let body = init?.body;
  if (!body && typeof input !== 'string') body = await input.clone().text().catch(() => '');
  const data = body ? JSON.parse(body) : null;
  if (method !== 'GET') mock.last = { method, path, data };
  await new Promise((r) => setTimeout(r, mock.delay ?? 80)); // window.__mock.delay = 400 feels like the real server
  for (const [m, pattern, handle] of routes) {
    const match = path.match(pattern);
    if (m === method && match) {
      const result = handle(url, data, match);
      return Array.isArray(result) && typeof result[1] === 'number' ? json(result[0], result[1]) : json(result);
    }
  }
  console.warn('mock: unmocked', method, path);
  return json({ code: 'SYS-E004', message: 'العنصر غير موجود.', details: [] }, 404);
};

const page = ng.getComponent(document.querySelector('app-login-page'));
page.auth.accessToken = async () => 'x';
page.auth.whenReady = async () => {};
page.auth.signOut = async () => {};
page.auth.session.set({ access_token: 'x', user: { email: me.email } });
await page.router.navigateByUrl(window.__mockGo || '/expenses/home');
