import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Api } from '../../core/api/api';
import { Dialogs } from '../../shared/sheet/dialogs';
import { Toasts } from '../../shared/toast/toast';
import { BankDiffBar } from './bank-diff-bar';
import { goneTexts } from './bank-diff';
import { EntrySheets } from './entry-sheets';
import { ExpensesStore } from './expenses-store';

describe('A skipped difference that seems to have left the bank (B-26)', () => {
  function render(home: object, balance: object | null = null) {
    const log: string[] = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: ExpensesStore, useValue: { home: signal(home), accountId: signal('a1'), refresh: () => log.push('refresh') } },
        { provide: Api, useValue: { answerSkipped: async (id: string, there: boolean) => { log.push(id + ' ' + there); return { balance }; } } },
        { provide: EntrySheets, useValue: {} },
        { provide: Dialogs, useValue: {} },
        { provide: Toasts, useValue: { show: (t: string) => log.push(t) } },
      ],
    });
    const fixture = TestBed.createComponent(BankDiffBar);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const tap = async (n: number) => {
      el.querySelectorAll<HTMLButtonElement>('.bd-gone button')[n].click();
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r, 0));
    };
    return { el, log, tap };
  }

  it('says which way it went', () => {
    expect(goneTexts('-1000.00').title).toContain('1,000');
    expect(goneTexts('-1000.00').sub).toContain('طلعت من البنك');
    expect(goneTexts('12.00').sub).toContain('رجعت للبنك');
  });

  it('shows nothing when there is nothing to ask, or the server is older', () => {
    expect(render({ bankBalance: null }).el.querySelector('section')).toBeNull();
  });

  it('"صح" forgets it', async () => {
    const { log, tap } = render({ skippedGone: '-1000.00' });
    await tap(0);
    expect(log).toEqual(['a1 false', 'تمام', 'refresh']);
  });

  it('"لا" counts it again, beside a difference that shows', async () => {
    const { el, log, tap } = render(
      { skippedGone: '-1000.00', bankBalance: { bank: '10.00', app: '13.00', diff: '3.00', cycleStart: '2026-11-01' } }, { diff: '1003.00' });
    expect(el.querySelectorAll('section').length).toBe(2);
    await tap(1);
    expect(log).toEqual(['a1 true', 'رجعنا نحسبها', 'refresh']);
  });
});
