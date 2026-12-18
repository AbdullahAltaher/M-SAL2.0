import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Api } from '../../core/api/api';
import { Day, Entry, Home } from '../../core/api/models';
import { BudgetsStore } from '../../core/data/budgets-store';
import { Toasts } from '../../shared/toast/toast';
import { Gratitude } from '../gratitude/gratitude';
import { ExpensesStore } from './expenses-store';

const entry = (id: string, entryDate: string, amount = '18.00'): Entry => ({
  id, type: 'EXPENSE', amount, name: 'قهوة', categoryId: 'c1', entryDate, accountId: 'a1',
  createdAt: entryDate + 'T09:00:00Z', updatedAt: entryDate + 'T09:00:00Z', version: 0,
});
const old = entry('e1', '2026-11-05');
const home = (isOpen = true): Home => ({
  today: '2026-11-11', account: { id: 'a1', name: 'مصاريفي' }, activeAccounts: [], cycleKeys: ['cy1'],
  selected: { key: 'cy1', cycle: { id: 'cy1', startDate: '2026-11-01', expectedNextSalaryDate: null, lastDay: null, isOpen }, summary: null, noCycleTotal: null },
  recent: [old], pendingCount: 0, pendingTotal: 0,
} as unknown as Home);
const days: Day[] = [{ date: '2026-11-05', spent: '18.00', extra: '0.00', entries: [old] }];

describe('A copy without waiting (R-ENT-07, DESIGN.md D-46)', () => {
  let answer: { ok: (e: Entry) => void; fail: (e: unknown) => void };
  const purged: string[] = [];
  let store: ExpensesStore;
  let toasts: Toasts;

  beforeEach(() => {
    purged.length = 0;
    TestBed.configureTestingModule({
      providers: [
        { provide: BudgetsStore, useValue: { currentId: signal('b1') } },
        { provide: Gratitude, useValue: { added: () => undefined, close: () => undefined } },
        {
          provide: Api,
          useValue: {
            duplicateEntry: () => new Promise<Entry>((ok, fail) => (answer = { ok, fail })),
            purgeEntry: async (id: string) => void purged.push(id),
          },
        },
      ],
    });
    store = TestBed.inject(ExpensesStore);
    toasts = TestBed.inject(Toasts);
    store.home.set(home());
  });

  it('is in today at once, and keeps its row when the server answers and the list reloads', async () => {
    const { key, done } = store.duplicate(old);
    expect(store.recent().map((e) => [e.id, e.entryDate])).toEqual([[key, '2026-11-11'], ['e1', '2026-11-05']]);
    expect(store.shownDays(days, null).map((d) => [d.date, d.spent])).toEqual([['2026-11-11', '18.00'], ['2026-11-05', '18.00']]);
    expect(store.isCopying(key)).toBe(true);

    const made = { ...entry('e2', '2026-11-11'), cycleKey: 'cy1' };
    answer.ok(made);
    await done;
    expect(store.recent().map((e) => e.id)).toEqual(['e2', 'e1']);
    expect(store.keyOf('e2')).toBe(key);

    // the server's list has it now: once, with the server's total
    const reloaded: Day[] = [{ date: '2026-11-11', spent: '18.00', extra: '0.00', entries: [made] }, ...days];
    expect(store.shownDays(reloaded, null)).toEqual(reloaded);
  });

  it('adds to a day already there, and shows in a filtered list only beside its original', () => {
    store.duplicate(old);
    const today: Day = { date: '2026-11-11', spent: '46.25', extra: '0.00', entries: [entry('e9', '2026-11-11', '46.25')] };
    expect(store.shownDays([today, ...days], null)[0].spent).toBe('64.25');
    expect(store.shownDays([today], () => true)).toEqual([today]);
    expect(store.shownDays(days, () => true).length).toBe(2);
  });

  it('does not show in a closed cycle, where today is not', () => {
    store.home.set(home(false));
    store.duplicate(old);
    expect(store.recent()).toEqual([old]);
    expect(store.shownDays(days, null)).toEqual(days);
  });

  it('leaves the list again when the server refuses, with the reason', async () => {
    const { done } = store.duplicate(old);
    answer.fail({ code: 'SYS-E001', message: 'صار خطأ' });
    await expect(done).rejects.toEqual({ code: 'SYS-E001', message: 'صار خطأ' });
    expect(store.recent()).toEqual([old]);
  });

  it('undoes before the answer: gone at once, and deleted once the server made it', async () => {
    const { done } = store.duplicate(old);
    toasts.act();
    expect(store.recent()).toEqual([old]);
    answer.ok({ ...entry('e2', '2026-11-11'), cycleKey: 'cy1' });
    await done;
    await new Promise((r) => setTimeout(r));
    expect(purged).toEqual(['e2']);
    expect(store.recent()).toEqual([old]);
  });

  it('undoes after the answer: gone at once, even from the list the server sent', async () => {
    const { done } = store.duplicate(old);
    const made = { ...entry('e2', '2026-11-11'), cycleKey: 'cy1' };
    answer.ok(made);
    await done;
    store.home.set({ ...home(), recent: [made, old] });
    toasts.act();
    expect(store.recent()).toEqual([old]);
    expect(store.shownDays([{ date: '2026-11-11', spent: '18.00', extra: '0.00', entries: [made] }, ...days], null)).toEqual(days);
    await new Promise((r) => setTimeout(r));
    expect(purged).toEqual(['e2']);
  });
});
