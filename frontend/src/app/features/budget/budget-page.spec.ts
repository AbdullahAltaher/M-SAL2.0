import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { environment } from '../../../environments/environment';
import { Budget } from '../../core/api/models';
import { BudgetsStore } from '../../core/data/budgets-store';
import { Toasts } from '../../shared/toast/toast';
import { BudgetPage } from './budget-page';
import { LedgerStore } from './ledger-store';

const item = (id: string, name: string, amount: string, isDone: boolean) =>
  ({ id, name, amount, isApprox: false, isDone, sortOrder: 1, version: 0 });

const budget: Budget = {
  id: 'b1', name: 'سارة', monthLabel: 'نوفمبر 2026', salaryLabel: 'الراتب', salary: { amount: '1000.00', isApprox: false },
  groups: [
    { id: 'g1', title: 'التزامات', sortOrder: 1, items: [item('i1', 'إيجار', '400.00', true), item('i2', 'كهرباء', '100.00', false)],
      totals: { subtotal: '500.00', subtotalApprox: false, balanceAfter: '500.00', balanceApprox: false }, version: 0 },
    { id: 'g2', title: 'ادخار', sortOrder: 2, items: [item('i3', 'حصالة', '200.00', false)],
      totals: { subtotal: '200.00', subtotalApprox: false, balanceAfter: '300.00', balanceApprox: false }, version: 0 },
  ],
  totals: { final: '300.00', finalApprox: false }, lastAccountId: null, version: 0,
};

describe('BudgetPage (DESIGN.md D-05, D-14)', () => {
  afterEach(() => localStorage.removeItem('msal2.budget.folded'));

  async function render() {
    await TestBed.configureTestingModule({
      imports: [BudgetPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    TestBed.inject(BudgetsStore).currentId.set('b1');
    const fixture = TestBed.createComponent(BudgetPage);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r)); // the load waits for pending saves first
    TestBed.inject(HttpTestingController).expectOne(`${environment.apiUrl}/budgets/b1`).flush(budget);
    await new Promise((r) => setTimeout(r));
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('shows the remaining, the salary and the paid items in the card', async () => {
    const { el } = await render();
    expect(el.querySelector('#finalBalance')?.textContent?.trim()).toBe('300');
    expect(el.querySelector<HTMLInputElement>('#salaryAmount')?.value).toBe('1,000');
    expect(el.querySelector('.b-done')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('صُرف 1 من 3 بنود');
  });

  it('says what is still to pay, and how many of each group are paid (R-BUD-07)', async () => {
    const { fixture, el } = await render();
    const text = (s: string) => el.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim();
    expect(text('.b-left')).toBe('باقي عليك 300');
    expect([...el.querySelectorAll('.b-gcount')].map((c) => c.textContent?.trim())).toEqual(['1 من 2', '0 من 1']);
    const ledger = TestBed.inject(LedgerStore);
    ledger.state.update((s) => s && { ...s, groups: s.groups.map((g) => ({ ...g, items: g.items.map((i) => ({ ...i, isDone: true })) })) });
    fixture.detectChanges();
    expect(text('.b-left')).toBe('كل البنود مصروفة');
    expect(el.querySelectorAll('.b-gcount.all')).toHaveLength(2);
  });

  it('deletes an item dragged to the right, and "تراجع" brings it back (D-59)', async () => {
    const { fixture, el } = await render();
    const row = () => el.querySelector<HTMLElement>('[data-row="i1"]');
    const drag = (to: number, up = true) => {
      const at = (type: string, x: number) => row()!.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'touch', clientX: 50 + x, clientY: 10, bubbles: true }));
      at('pointerdown', 0);
      at('pointermove', 20);
      at('pointermove', to);
      if (up) at('pointerup', to);
      fixture.detectChanges();
    };
    drag(60);
    expect(row()).not.toBeNull();
    expect(row()!.style.getPropertyValue('--sx')).toBe('');
    drag(-200);
    expect(row()).not.toBeNull();
    drag(140, false);
    expect(row()!.classList).toContain('armed');
    drag(140);
    expect(row()).toBeNull();
    const toasts = TestBed.inject(Toasts);
    expect(toasts.current()?.text).toBe('حُذف «إيجار»');
    toasts.act();
    fixture.detectChanges();
    expect(row()).not.toBeNull();
  });

  it('folds a group, and keeps it folded on this device', async () => {
    const { fixture, el } = await render();
    const group = () => el.querySelector('[data-block="g2"]')!;
    expect(group().classList.contains('open')).toBe(true);
    group().querySelector<HTMLButtonElement>('.b-chev')!.click();
    fixture.detectChanges();
    expect(group().classList.contains('open')).toBe(false);
    expect(group().querySelector<HTMLElement>('.g-col')!.inert).toBe(true);
    expect(JSON.parse(localStorage.getItem('msal2.budget.folded')!)).toEqual(['g2']);
  });

  it('keeps the tools in the ⋯ menu', async () => {
    const { fixture, el } = await render();
    expect(el.querySelector('.b-tools-menu')).toBeNull();
    el.querySelector<HTMLButtonElement>('.b-tools')!.click();
    fixture.detectChanges();
    expect([...el.querySelectorAll('.b-tools-menu .nm')].map((n) => n.textContent)).toEqual(['شهر جديد', 'إيصال', 'تصدير', 'استيراد']);
  });
});
