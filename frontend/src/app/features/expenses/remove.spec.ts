import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Api } from '../../core/api/api';
import { Day, Entry, EntryType, Home } from '../../core/api/models';
import { BudgetsStore } from '../../core/data/budgets-store';
import { Toasts } from '../../shared/toast/toast';
import { Gratitude } from '../gratitude/gratitude';
import { daysWith, recentWith } from './day-lists';
import { ExpensesStore } from './expenses-store';

const entry = (id: string, entryDate: string, amount: string, type: EntryType = 'EXPENSE', hour = '09'): Entry => ({
  id, type, amount, name: 'قهوة', categoryId: 'c1', entryDate, accountId: 'a1',
  createdAt: `${entryDate}T${hour}:00:00Z`, updatedAt: `${entryDate}T${hour}:00:00Z`, version: 0,
});
const a = entry('a', '2026-11-11', '18.00', 'EXPENSE', '10');
const b = entry('b', '2026-11-11', '46.25', 'EXPENSE', '09');
const income = entry('i', '2026-11-11', '100.00', 'INCOME', '08');
const c = entry('c', '2026-11-05', '120.00');
const days: Day[] = [
  { date: '2026-11-11', spent: '64.25', extra: '100.00', entries: [a, b, income] },
  { date: '2026-11-05', spent: '120.00', extra: '0.00', entries: [c] },
];
const ids = (list: Day[]) => list.map((d) => [d.date, d.spent, d.extra, d.entries.map((e) => e.id).join()]);

describe('The lists after what was just done here (day-lists.ts)', () => {
  it('changes nothing when there is nothing to change', () => {
    expect(daysWith(days, [], new Set())).toBe(days);
    expect(daysWith(days, [a], new Set(['gone']))).toBe(days);
  });

  it('takes an entry out with its amount, and an emptied day with it', () => {
    expect(ids(daysWith(days, [], new Set(['b'])))).toEqual([['2026-11-11', '18.00', '100.00', 'a,i'], ['2026-11-05', '120.00', '0.00', 'c']]);
    expect(ids(daysWith(days, [], new Set(['i', 'c'])))).toEqual([['2026-11-11', '64.25', '0.00', 'a,b']]);
  });

  it('puts an entry back where the server has it, and its day too', () => {
    const without = daysWith(days, [], new Set(['b', 'c']));
    expect(ids(daysWith(without, [c, b], new Set()))).toEqual(ids(days));
  });

  it('keeps the last five on the home screen', () => {
    const five = [1, 2, 3, 4, 5].map((n) => entry('r' + n, `2026-11-0${6 - n}`, '10.00'));
    expect(recentWith(five, [a], new Set()).map((e) => e.id)).toEqual(['a', 'r1', 'r2', 'r3', 'r4']);
    expect(recentWith(five, [], new Set(['r2'])).map((e) => e.id)).toEqual(['r1', 'r3', 'r4', 'r5']);
  });
});

describe('Deleting without waiting (R-ENT-09, DESIGN.md D-47)', () => {
  let answer: { ok: () => void; fail: (e: unknown) => void };
  const restored: string[] = [];
  let restoreFails = false;
  let store: ExpensesStore;
  let toasts: Toasts;
  const turn = () => new Promise((r) => setTimeout(r));

  beforeEach(() => {
    restored.length = 0;
    restoreFails = false;
    TestBed.configureTestingModule({
      providers: [
        { provide: BudgetsStore, useValue: { currentId: signal('b1') } },
        { provide: Gratitude, useValue: { added: () => undefined, close: () => undefined } },
        {
          provide: Api,
          useValue: {
            deleteEntry: () => new Promise<void>((ok, fail) => (answer = { ok, fail })),
            restoreEntry: async (id: string) => {
              if (restoreFails) throw { code: 'NETWORK', message: 'لا يوجد اتصال' };
              restored.push(id);
              return { ...b, version: 2 };
            },
          },
        },
      ],
    });
    store = TestBed.inject(ExpensesStore);
    toasts = TestBed.inject(Toasts);
    store.accountId.set('a1');
    store.home.set({
      today: '2026-11-11', account: { id: 'a1', name: 'مصاريفي' }, activeAccounts: [], cycleKeys: ['cy1'],
      selected: { key: 'cy1', cycle: null, summary: null, noCycleTotal: null }, recent: [a, b, c], pendingCount: 0, pendingTotal: 0,
    } as unknown as Home);
  });

  const recent = () => store.recent().map((e) => e.id).join();

  it('leaves the lists at once, and stays out when the server answers', async () => {
    const done = store.remove(b);
    expect(recent()).toBe('a,c');
    expect(store.shownDays(days, null)[0].spent).toBe('18.00');
    expect(toasts.current()?.text).toBe('حُذف «قهوة»');
    answer.ok();
    await done;
    expect(recent()).toBe('a,c');
  });

  it('comes back with the reason when the server refuses', async () => {
    const done = store.remove(b);
    answer.fail({ code: 'SYS-E001', message: 'صار خطأ' });
    await expect(done).rejects.toEqual({ code: 'SYS-E001', message: 'صار خطأ' });
    expect(recent()).toBe('a,b,c');
  });

  it('undoes before the answer: back at once, and restored once the server deleted it', async () => {
    const done = store.remove(b);
    toasts.act();
    expect(recent()).toBe('a,b,c');
    expect(restored).toEqual([]);
    answer.ok();
    await done;
    await turn();
    expect(restored).toEqual(['b']);
    expect(recent()).toBe('a,b,c');
  });

  it('undoes after the lists came without it: back at once in its place, with its new version', async () => {
    const done = store.remove(b);
    answer.ok();
    await done;
    store.home.update((h) => ({ ...h!, recent: [a, c] }));
    toasts.act();
    expect(recent()).toBe('a,b,c');
    const server = daysWith(days, [], new Set(['b']));
    expect(ids(store.shownDays(server, null))).toEqual(ids(days));
    expect(store.shownDays(server, () => false)).toBe(server);
    await turn();
    expect(store.recent()[1].version).toBe(2);
  });

  it('leaves again when bringing it back fails, with the reason', async () => {
    const done = store.remove(b);
    answer.ok();
    await done;
    restoreFails = true;
    toasts.act();
    await turn();
    expect(recent()).toBe('a,c');
    expect(toasts.current()?.text).toBe('لا يوجد اتصال');
  });

  it('shows again when restored from the deleted list', async () => {
    const done = store.remove(b);
    answer.ok();
    await done;
    store.refresh();
    expect(recent()).toBe('a,b,c');
  });
});
