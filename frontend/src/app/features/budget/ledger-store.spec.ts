import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import { Budget } from '../../core/api/models';
import { BudgetsStore } from '../../core/data/budgets-store';
import { LedgerStore, displayRaw, unpaidOf } from './ledger-store';

const budget: Budget = {
  id: 'b1', name: 'الأساسي', monthLabel: 'نوفمبر 2026', salaryLabel: 'الراتب',
  salary: { amount: '15000.00', isApprox: false }, lastAccountId: null, version: 3,
  totals: { final: '9600.00', finalApprox: true },
  groups: [{
    id: 'g1', title: 'التزامات ثابتة', sortOrder: 1, version: 1,
    totals: { subtotal: '5400.00', subtotalApprox: true, balanceAfter: '9600.00', balanceApprox: true },
    items: [
      { id: 'i1', name: 'إيجار', amount: '5000.00', isApprox: false, isDone: false, sortOrder: 1, version: 2 },
      { id: 'i2', name: 'كهرباء', amount: '400.00', isApprox: true, isDone: false, sortOrder: 2, version: 0 },
    ],
  }],
};

/** API.md section 5: auto-save after 600ms, one request at a time per record, with the latest version. */
describe('LedgerStore', () => {
  let store: LedgerStore;
  let http: HttpTestingController;
  const api = environment.apiUrl;

  beforeEach(async () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    store = TestBed.inject(LedgerStore);
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(BudgetsStore).currentId.set('b1');
    const loading = store.load();
    await vi.advanceTimersByTimeAsync(0);
    http.expectOne(`${api}/budgets/b1`).flush(budget);
    await loading;
  });

  afterEach(() => vi.useRealTimers());

  it('computes totals while typing, with "~" spreading down (R-BUD-01, R-BUD-02)', () => {
    expect(store.totals()?.groups[0]).toEqual({ subtotal: 5400, subtotalApprox: true, balanceAfter: 9600, balanceApprox: true });
    store.editAmount('i1', '5500');
    expect(store.totals()?.final).toBe(9100);
    expect(displayRaw('~1234.5')).toBe('~1,234.5');
  });

  it('shows a new item at once, and saves what was typed in it once the server has made it (D-58)', async () => {
    const { id, saved } = store.addItem('g1');
    expect(store.state()?.groups[0].items.at(-1)).toEqual({ id, name: '', raw: '', isDone: false });
    store.editName(id, 'نت', true);
    await vi.advanceTimersByTimeAsync(0);
    http.expectNone((r) => r.method === 'PATCH');
    http.expectOne(`${api}/budget-groups/g1/items`).flush({ id: 'i9', name: '', amount: null, isApprox: false, isDone: false, sortOrder: 3, version: 0 });
    await saved;
    await vi.advanceTimersByTimeAsync(0);
    const patch = http.expectOne(`${api}/budget-items/i9`);
    expect(patch.request.body).toEqual({ name: 'نت', version: 0 });
    patch.flush({ id: 'i9', name: 'نت', amount: null, isApprox: false, isDone: false, sortOrder: 3, version: 1 });
    await vi.advanceTimersByTimeAsync(0);
    // the row keeps its id, so the field being typed in is not made again
    expect(store.state()?.groups[0].items.at(-1)).toMatchObject({ id, name: 'نت' });
    store.deleteItem(id);
    await vi.advanceTimersByTimeAsync(8000);
    http.expectOne({ method: 'DELETE', url: `${api}/budget-items/i9` }).flush(null);
  });

  it('waits for it, and for what was typed in it, before another budget loads', async () => {
    const { id } = store.addItem('g1');
    store.editName(id, 'نت');
    let done = false;
    void store.flushAll().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(0);
    http.expectOne(`${api}/budget-groups/g1/items`).flush({ id: 'i9', name: '', amount: null, isApprox: false, isDone: false, sortOrder: 3, version: 0 });
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    http.expectOne(`${api}/budget-items/i9`).flush({ id: 'i9', name: 'نت', amount: null, isApprox: false, isDone: false, sortOrder: 3, version: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
  });

  it('takes a new item away again when the server cannot make it, or when it is deleted first', async () => {
    const lost = store.addItem('g1');
    const why = lost.saved.then(() => null, (e: unknown) => e);
    store.editName(lost.id, 'نت');
    http.expectOne(`${api}/budget-groups/g1/items`).flush({ code: 'SYS-E001', message: 'خطأ', details: [] }, { status: 500, statusText: 'x' });
    expect(await why).not.toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.state()?.groups[0].items).toHaveLength(2);
    http.expectNone((r) => r.method === 'PATCH');

    const quick = store.addItem('g1');
    expect(store.deleteItem(quick.id)).toBeNull();
    expect(store.state()?.groups[0].items).toHaveLength(2);
    http.expectOne(`${api}/budget-groups/g1/items`).flush({ id: 'i8', name: '', amount: null, isApprox: false, isDone: false, sortOrder: 3, version: 0 });
    await vi.advanceTimersByTimeAsync(0);
    http.expectOne({ method: 'DELETE', url: `${api}/budget-items/i8` }).flush(null);
  });

  const names = () => store.state()?.groups[0].items.map((i) => i.name);

  it('deletes an item on screen at once, and on the server only after "تراجع" is gone (D-59)', async () => {
    const undo = store.deleteItem('i1');
    expect(undo).not.toBeNull();
    expect(names()).toEqual(['كهرباء']);
    expect(store.totals()?.final).toBe(14600);
    await vi.advanceTimersByTimeAsync(7000);
    http.expectNone((r) => r.method === 'DELETE');
    await vi.advanceTimersByTimeAsync(500);
    http.expectOne({ method: 'DELETE', url: `${api}/budget-items/i1` }).flush(null);
  });

  it('brings it back to its place as it was, and the server never hears of it', async () => {
    store.deleteItem('i1')!();
    expect(names()).toEqual(['إيجار', 'كهرباء']);
    expect(store.cameBack()).toBe('i1');
    await vi.advanceTimersByTimeAsync(10000);
    http.expectNone((r) => r.method === 'DELETE');
    expect(store.cameBack()).toBeNull();
  });

  it('deletes it for good before another budget loads, and "تراجع" then makes one like it', async () => {
    const undo = store.deleteItem('i2')!;
    void store.flushAll();
    await vi.advanceTimersByTimeAsync(0);
    http.expectOne({ method: 'DELETE', url: `${api}/budget-items/i2` }).flush(null);
    await vi.advanceTimersByTimeAsync(0);
    undo();
    expect(store.state()?.groups[0].items.at(-1)).toMatchObject({ name: 'كهرباء', raw: '~400', isDone: false });
    http.expectOne(`${api}/budget-groups/g1/items`).flush({ id: 'i9', name: '', amount: null, isApprox: false, isDone: false, sortOrder: 3, version: 0 });
    await vi.advanceTimersByTimeAsync(0);
    expect(http.expectOne(`${api}/budget-items/i9`).request.body).toEqual({ name: 'كهرباء', amount: '400', isApprox: true, version: 0 });
  });

  it('brings it back when the server cannot delete it, and says it was not saved', async () => {
    store.deleteItem('i1');
    await vi.advanceTimersByTimeAsync(7500);
    http.expectOne({ method: 'DELETE', url: `${api}/budget-items/i1` }).flush({ code: 'SYS-E001', message: 'خطأ', details: [] }, { status: 500, statusText: 'x' });
    await vi.advanceTimersByTimeAsync(0);
    expect(names()).toEqual(['إيجار', 'كهرباء']);
    expect(store.failed()).toBe(true);
  });

  it('adds up what is still to pay, "~" if any of it is (R-BUD-07)', () => {
    expect(store.unpaid()).toEqual({ count: 2, amount: 5400, isApprox: true });
    expect(unpaidOf([{ id: 'a', name: '', raw: '0.1', isDone: false }, { id: 'b', name: '', raw: '0.2', isDone: false }, { id: 'c', name: '', raw: '~9', isDone: true }]))
      .toEqual({ count: 2, amount: 0.3, isApprox: false });
    expect(unpaidOf([])).toEqual({ count: 0, amount: 0, isApprox: false });
  });

  it('saves 600ms after typing stops, as one request with the latest version', async () => {
    store.editAmount('i1', '51');
    store.editAmount('i1', '510');
    await vi.advanceTimersByTimeAsync(599);
    http.expectNone(`${api}/budget-items/i1`);
    await vi.advanceTimersByTimeAsync(1);
    const req = http.expectOne(`${api}/budget-items/i1`);
    expect(req.request.body).toEqual({ amount: '510', isApprox: false, version: 2 });
    req.flush({ ...budget.groups[0].items[0], amount: '510.00', version: 3 });
    await vi.advanceTimersByTimeAsync(0);

    // The next save uses the new version
    store.editName('i1', 'إيجار البيت', true);
    await vi.advanceTimersByTimeAsync(0);
    expect(http.expectOne(`${api}/budget-items/i1`).request.body).toEqual({ name: 'إيجار البيت', version: 3 });
  });

  it('waits for the request in flight before sending the next one for the same record', async () => {
    store.toggleDone('i2');
    await vi.advanceTimersByTimeAsync(0);
    const first = http.expectOne(`${api}/budget-items/i2`);
    expect(first.request.body).toEqual({ isDone: true, version: 0 });
    store.editName('i2', 'كهرباء ومي', true);
    await vi.advanceTimersByTimeAsync(0);
    http.expectNone(`${api}/budget-items/i2`);
    first.flush({ ...budget.groups[0].items[1], isDone: true, version: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(http.expectOne(`${api}/budget-items/i2`).request.body).toEqual({ name: 'كهرباء ومي', version: 1 });
  });

  it('sends an empty salary as null', async () => {
    store.editSalary('', true);
    await vi.advanceTimersByTimeAsync(0);
    expect(http.expectOne(`${api}/budgets/b1`).request.body).toEqual({ salary: null, version: 3 });
  });
});
