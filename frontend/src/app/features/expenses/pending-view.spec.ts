import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { Api } from '../../core/api/api';
import { Category, PendingEntry } from '../../core/api/models';
import { SessionStore } from '../../core/session/session-store';
import { Toasts } from '../../shared/toast/toast';
import { Gratitude } from '../gratitude/gratitude';
import { EntrySheets } from './entry-sheets';
import { ExpensesStore } from './expenses-store';
import { cleanMerchant, pendingLabel } from './pending-label';
import { CardDone, PendingCard, PendingView } from './pending-view';

describe('pendingLabel (BANK-SMS.md B-04)', () => {
  it('counts in Arabic', () => {
    expect(pendingLabel(1)).toBe('طلب واحد');
    expect(pendingLabel(2)).toBe('طلبان');
    expect(pendingLabel(3)).toBe('3 طلبات');
    expect(pendingLabel(10)).toBe('10 طلبات');
    expect(pendingLabel(11)).toBe('11 طلبًا');
  });
});

describe('cleanMerchant (as the server cleans it)', () => {
  it('makes capitals and turns signs into single spaces', () => {
    expect(cleanMerchant('Al-Sarab  cafeteria.')).toBe('AL SARAB CAFETERIA');
    expect(cleanMerchant('AL SARAB CAFETERIA')).toBe('AL SARAB CAFETERIA');
  });
});

/** Made-up merchants and amounts (the repository is public). */
const categories: Category[] = [
  { id: 'c-food', code: 'cat_food', name: 'أكل ومطاعم', emoji: '🍔', isHidden: false, sortOrder: 0, version: 0 },
  { id: 'c-shop', code: 'cat_shopping', name: 'ملابس وتسوق', emoji: '🛍️', isHidden: false, sortOrder: 1, version: 0 },
];

function pending(over: Partial<PendingEntry> = {}): PendingEntry {
  return {
    id: 'p1', accountId: 'a1', amount: '12.00', merchant: 'BLUE FALCON CAFETERIA', categoryId: 'c-food', askEachTime: false,
    receivedAt: '2026-11-11T08:42:00Z', entryDate: '2026-11-11', smsText: 'Transaction of AED 12.00 debited ...', ...over,
  };
}

@Component({
  imports: [PendingCard],
  template: `<app-pending-card [entry]="entry()" [categories]="cats" today="2026-11-11" (done)="done.push($event)" />`,
})
class Host {
  entry = signal(pending());
  cats = categories;
  done: CardDone[] = [];
}

describe('PendingCard (BANK-SMS.md B-18)', () => {
  const approved: unknown[] = [];
  let offline = false;

  beforeEach(async () => {
    approved.length = 0;
    offline = false;
    await TestBed.configureTestingModule({
      imports: [Host],
      providers: [
        {
          provide: ExpensesStore,
          useValue: { categories: signal(categories), accounts: signal([]), budgetId: signal('b1'), catOf: () => categories[0] },
        },
        { provide: SessionStore, useValue: { user: signal({ timeZone: 'Asia/Dubai' }) } },
        {
          provide: Api,
          useValue: {
            suggestions: async () => ({ suggestions: [] }),
            approvePending: async (id: string, body: unknown) => {
              if (offline) throw { code: 'NETWORK', message: 'لا يوجد اتصال، لا يمكن الحفظ الآن.' };
              approved.push({ id, body });
              return { id: 'e1', amount: '12.00', accountId: 'a1', cycleKey: 'cy1' };
            },
            ignorePending: async () => undefined,
          },
        },
      ],
    }).compileComponents();
  });

  function render(entry = pending()) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.entry.set(entry);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, host: fixture.componentInstance };
  }

  const settle = async (fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) => {
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 300));
    fixture.detectChanges();
  };

  it('shows the merchant, the time in the user’s zone and the suggested category', () => {
    const { el } = render();
    expect(el.querySelector('.pc-merchant')?.textContent).toBe('BLUE FALCON CAFETERIA');
    expect(el.querySelector('.pc-when')?.textContent).toContain('اليوم 12:42');
    expect(el.querySelector('.pc-chip')?.textContent).toContain('أكل ومطاعم');
    expect(el.querySelector('.pc-remember')).toBeNull();
  });

  it('needs a description before approving', async () => {
    const { el, fixture } = render();
    el.querySelector<HTMLButtonElement>('.pc-acts .primary')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.pc-err')?.textContent).toBe('اكتب وصف');
    expect(approved).toEqual([]);
  });

  it('needs a category before approving, and opens the picker', () => {
    const { el, fixture } = render(pending({ categoryId: null }));
    el.querySelector<HTMLButtonElement>('.pc-acts .primary')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.pc-err')?.textContent).toBe('اختر فئة قبل الاعتماد.');
    expect(el.querySelectorAll('.pc-cats .g-fchip').length).toBe(2);
    expect(approved).toEqual([]);
  });

  it('offers "remember" only after the category changed, and sends it', async () => {
    const { el, fixture, host } = render();
    el.querySelector<HTMLButtonElement>('.pc-chip')!.click();
    fixture.detectChanges();
    [...el.querySelectorAll<HTMLButtonElement>('.pc-cats .g-fchip')].find((b) => b.textContent?.includes('ملابس'))!.click();
    fixture.detectChanges();
    expect(el.querySelector('.pc-remember')).not.toBeNull();
    el.querySelector<HTMLButtonElement>('.pc-remember .st-switch')!.click();
    const name = el.querySelector<HTMLInputElement>('.pc-name')!;
    name.value = 'هدية';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.pc-acts .primary')!.click();
    await settle(fixture);
    expect(approved).toEqual([{ id: 'p1', body: { categoryId: 'c-shop', name: 'هدية', detail: '', remember: true, entryDate: '2026-11-11' } }]);
    expect(host.done.map((d) => d.remembered)).toEqual(['c-shop']);
    expect(host.done[0].kind).toBe('approve');
  });

  it('counts on another day when picked, such as yesterday after midnight (B-21)', async () => {
    const { el, fixture } = render();
    const chip = el.querySelector<HTMLButtonElement>('.pc-date')!;
    expect(chip.textContent).toContain('اليوم');
    chip.click();
    fixture.detectChanges();
    [...el.querySelectorAll<HTMLButtonElement>('.pc-dates .g-dchip')].find((b) => b.textContent?.includes('أمس'))!.click();
    fixture.detectChanges();
    expect(el.querySelector('.pc-date')?.textContent).toContain('أمس');
    expect(el.querySelector('.pc-date')?.classList).toContain('moved');
    const name = el.querySelector<HTMLInputElement>('.pc-name')!;
    name.value = 'سحور';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.pc-acts .primary')!.click();
    await settle(fixture);
    expect(approved).toEqual([{ id: 'p1', body: { categoryId: 'c-food', name: 'سحور', detail: '', remember: false, entryDate: '2026-11-10' } }]);
  });

  it('never offers "remember" for a merchant picked every time (B-15)', () => {
    const { el, fixture } = render(pending({ categoryId: null, askEachTime: true }));
    expect(el.querySelector('.pc-hint')?.textContent).toContain('تختار فئتها كل مرة');
    el.querySelector<HTMLButtonElement>('.pc-chip')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.pc-cats .g-fchip')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.pc-remember')).toBeNull();
  });

  it('shows the bank message as it came, on request (B-03)', () => {
    const { el, fixture } = render();
    expect(el.querySelector('.pc-sms')).toBeNull();
    el.querySelector<HTMLButtonElement>('.pc-smstog')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.pc-sms')?.textContent).toBe('Transaction of AED 12.00 debited ...');
  });

  it('goes at the tap, and comes back as it was with the reason when the save fails (D-43)', async () => {
    offline = true;
    const { el, fixture, host } = render();
    const name = el.querySelector<HTMLInputElement>('.pc-name')!;
    name.value = 'غداء';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.pc-acts .primary')!.click();
    fixture.detectChanges();
    // gone at once, before any answer
    expect((fixture.nativeElement as HTMLElement).querySelector('app-pending-card')!.classList).toContain('leaving');
    await settle(fixture);
    const card = (fixture.nativeElement as HTMLElement).querySelector('app-pending-card')!;
    expect(card.classList).not.toContain('leaving');
    expect(card.classList).not.toContain('gone');
    expect(el.querySelector('.pc-err')?.textContent).toContain('لا يوجد اتصال');
    expect(el.querySelector<HTMLInputElement>('.pc-name')!.value).toBe('غداء');
    expect(host.done).toEqual([]);
  });

  it('ignoring tells the page, without an entry', async () => {
    const { el, fixture, host } = render();
    el.querySelector<HTMLButtonElement>('.pc-acts .g-btn:not(.primary)')!.click();
    await settle(fixture);
    expect(host.done.map((d) => [d.id, d.kind])).toEqual([['p1', 'ignore']]);
    expect(await host.done[0].request).toBeUndefined();
  });
});

describe('PendingView, after the last request (D-48)', () => {
  const log: string[] = [];
  let homeArrives: () => void;
  let list: PendingEntry[];

  beforeEach(async () => {
    log.length = 0;
    list = [pending()];
    const home = new Promise<void>((r) => (homeArrives = r));
    await TestBed.configureTestingModule({
      imports: [PendingView],
      providers: [
        provideRouter([]),
        {
          provide: ExpensesStore,
          useValue: {
            categories: signal(categories), accounts: signal([]), activeAccounts: signal([]), budgetId: signal('b1'), accountId: signal('a1'),
            home: signal(null), pasted: signal(0), catOf: () => categories[0],
            nextHome: () => home, jumpTo: () => log.push('jump'), refresh: () => log.push('refresh'), markFresh: () => undefined,
          },
        },
        { provide: SessionStore, useValue: { user: signal({ timeZone: 'Asia/Dubai' }), today: signal('2026-11-11') } },
        { provide: EntrySheets, useValue: {} },
        { provide: Toasts, useValue: { show: (text: string) => log.push('toast ' + text.trim()) } },
        { provide: Gratitude, useValue: { added: (note: string) => log.push('thanks ' + note) } },
        {
          provide: Api,
          useValue: {
            suggestions: async () => ({ suggestions: ['غداء'] }),
            quick: async () => ({ shortcuts: [], categoryOrder: [] }),
            pendingEntries: async () => list,
            approvePending: async () => ({ id: 'e1', amount: '12.00', accountId: 'a1', cycleKey: 'cy1' }),
            ignorePending: async () => undefined,
          },
        },
      ],
    }).compileComponents();
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockImplementation(async (url) => !!log.push('go ' + url));
  });

  async function open() {
    const fixture = TestBed.createComponent(PendingView);
    const wait = async (ms: number) => {
      await new Promise((r) => setTimeout(r, ms));
      fixture.detectChanges();
    };
    fixture.detectChanges();
    await wait(20);
    await wait(20);
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, wait, press: (which: string) => el.querySelector<HTMLButtonElement>('.pc-acts ' + which)!.click() };
  }

  it('opens home only once its new figures are there, then the thanks, with no message over it', async () => {
    const { wait, press } = await open();
    press('.primary');
    await wait(500);
    expect(log).toEqual(['jump']);
    homeArrives();
    await wait(20);
    expect(log).toEqual(['jump', 'thanks أُضيف', 'go /expenses/home']);
  });

  it('does not pull the user back home from another page', async () => {
    const { fixture, wait, press } = await open();
    press('.primary');
    await wait(400);
    fixture.destroy();
    homeArrives();
    await new Promise((r) => setTimeout(r, 20));
    expect(log).toEqual(['jump', 'thanks أُضيف']);
  });

  it('with requests left it stays, and says what was added', async () => {
    list = [pending(), pending({ id: 'p2' })];
    const { wait, press } = await open();
    press('.primary');
    await wait(500);
    homeArrives();
    await wait(20);
    expect(log).toEqual(['jump', 'toast أُضيف:']);
  });

  it('after ignoring the only request it says so and goes home, without thanks', async () => {
    const { wait, press } = await open();
    press('.g-btn:not(.primary)');
    await wait(500);
    homeArrives();
    await wait(20);
    expect(log).toEqual(['refresh', 'toast تم التجاهل', 'go /expenses/home']);
  });
});
