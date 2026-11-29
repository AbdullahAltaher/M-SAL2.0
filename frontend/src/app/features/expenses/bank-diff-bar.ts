import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';

import { Api } from '../../core/api/api';
import { ApiError } from '../../core/api/api-error';
import { moneyText } from '../../core/util/money';
import { Icon } from '../../shared/components/icon';
import { MoneyView } from '../../shared/components/money';
import { Dialogs } from '../../shared/sheet/dialogs';
import { Toasts } from '../../shared/toast/toast';
import { diffTitle } from './bank-diff';
import { EntrySheets } from './entry-sheets';
import { ExpensesStore } from './expenses-store';

/**
 * The bank against the app (BANK-SMS.md B-24), above the account card and on the review page,
 * while they differ: what each holds, "سجّل الفرق" (one or more operations) and "تخطَّ" (accept it
 * for this cycle).
 */
@Component({
  selector: 'app-bank-diff-bar',
  imports: [Icon, MoneyView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (balance(); as b) {
      <section class="bd-bar" role="status" [attr.aria-label]="title()">
        <div class="bd-top">
          <span class="bd-ic" aria-hidden="true"><app-icon name="alert" [size]="20" /></span>
          <span class="bd-tx">
            <span class="bd-title" dir="rtl">{{ title() }}</span>
            <span class="bd-sub"><span dir="rtl">البنك</span><app-money [value]="b.bank" /><span class="sep" aria-hidden="true">·</span><span dir="rtl">التطبيق</span><app-money [value]="b.app" /></span>
          </span>
        </div>
        <div class="bd-acts">
          <button class="g-btn primary" type="button" [disabled]="busy()" (click)="sheets.settleDiff()">سجّل الفرق</button>
          <button class="g-btn" type="button" [disabled]="busy()" (click)="skip()">تخطَّ</button>
        </div>
      </section>
    }
  `,
})
export class BankDiffBar {
  protected readonly sheets = inject(EntrySheets);
  private readonly store = inject(ExpensesStore);
  private readonly api = inject(Api);
  private readonly dialogs = inject(Dialogs);
  private readonly toasts = inject(Toasts);

  protected readonly balance = computed(() => this.store.home()?.bankBalance ?? null);
  protected readonly title = computed(() => {
    const b = this.balance();
    return b ? diffTitle(b) : '';
  });
  protected readonly busy = signal(false);

  /** "تخطَّ": a difference not to record (an ignored request not added by hand, for one) */
  protected async skip(): Promise<void> {
    const b = this.balance();
    const accountId = this.store.accountId();
    if (!b || !accountId || this.busy()) return;
    const ok = await this.dialogs.confirm(
      `تتخطى فرق ${moneyText(Math.abs(Number(b.diff)))} بدون تسجيله؟ ما بيرجع يطلع في هذي الدورة.`, 'تخطّي الفرق', 'تخطَّ');
    if (!ok) return;
    this.busy.set(true);
    try {
      await this.api.skipBankBalance(accountId, b.diff);
      this.toasts.show('تم تخطّي الفرق');
    } catch (e) {
      this.toasts.show((e as ApiError).message);
    } finally {
      this.busy.set(false);
      this.store.refresh();
    }
  }
}
