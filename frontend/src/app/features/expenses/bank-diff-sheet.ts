import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';

import { Api } from '../../core/api/api';
import { ApiError } from '../../core/api/api-error';
import { SettleLine } from '../../core/api/models';
import { parseEntryAmount } from '../../core/util/amounts';
import { addDays, dayLabel, parseDate, weekdayDate } from '../../core/util/dates';
import { AED, formatMoney, moneyText } from '../../core/util/money';
import { Icon } from '../../shared/components/icon';
import { MoneyView } from '../../shared/components/money';
import { smoothRoom } from '../../shared/motion/smooth-room';
import { Sheets } from '../../shared/sheet/sheets';
import { Toasts } from '../../shared/toast/toast';
import { Gratitude } from '../gratitude/gratitude';
import { fils, laterLabel, leftOf, money, settleLabel } from './bank-diff';
import { ExpensesStore } from './expenses-store';

/**
 * "سجّل الفرق" (BANK-SMS.md B-24): a difference from the bank is often several operations (a fee
 * abroad, a charity box at the cash machine, another fee), each recorded on its own. It opens with
 * the whole difference and one operation, its amount filled with what is left. "أضف" folds the
 * operation into the list, the number on top goes down, and the next operation opens by itself,
 * until nothing is left, and all of them are saved at once. What is not known yet can wait (B-25):
 * with at least one operation added, a second button saves those, and the rest stays a difference.
 */
@Component({
  selector: 'app-bank-diff-sheet',
  imports: [Icon, MoneyView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bd-head" [class.done]="!open()">
      <span class="bd-lbl" dir="rtl">@if (!open()) {<app-icon name="check" [size]="15" [sw]="2.6" />}سجّل الفرق</span>
      <div class="bd-big"><bdi class="n" dir="ltr">{{ fmt(left()) }}</bdi><span class="u" dir="rtl">{{ unit }}</span></div>
      <div class="bd-sum">
        <span dir="rtl">مجموع ما سُجّل للفرق</span><app-money [value]="money(added())" />
        @if (added() > 0 && left() > 0) {
          <span class="sep" aria-hidden="true">·</span><span dir="rtl">باقي</span><app-money [value]="money(left())" />
        }
      </div>
      @if (income) {
        <p class="bd-note" dir="rtl">البنك فيه أكثر من التطبيق، فالعمليات تُسجَّل دخلاً.</p>
      }
    </div>

    @if (lines().length) {
      <ul class="bd-lines" aria-label="العمليات">
        @for (l of lines(); track l) {
          <li>
            <button class="bd-line" type="button" [attr.aria-label]="'عدّل: ' + l.name" (click)="edit($index)">
              <span class="e" aria-hidden="true">{{ cat(l.categoryId).emoji }}</span>
              <span class="bd-ln" dir="rtl">{{ l.name }}<small>{{ cat(l.categoryId).name }} · {{ day(l.entryDate) }}</small></span>
              <app-money [value]="l.amount" />
            </button>
            <button class="bs-x" type="button" [attr.aria-label]="'احذف: ' + l.name" (click)="remove($index)"><app-icon name="close" [size]="16" /></button>
          </li>
        }
      </ul>
    }

    @if (open()) {
      <div class="bd-ed">
        <div class="bd-edhead" dir="rtl">العملية {{ number() }}</div>
        <label class="bd-amt">
          <input #amountField class="field g-field" type="text" inputmode="decimal" dir="ltr" autocomplete="off" aria-label="المبلغ"
                 [class.bad]="badAmount()" [value]="amount()" (input)="setAmount(amountField.value)" (focus)="amountField.select()">
          <span class="u" dir="rtl">{{ unit }}</span>
        </label>
        <div class="g-chips" role="group" aria-label="الفئة">
          @for (c of categories(); track c.id) {
            <button class="g-fchip" type="button" [attr.aria-pressed]="c.id === categoryId()" (click)="pick(c.id)">
              <span class="e" aria-hidden="true">{{ c.emoji }}</span><span dir="rtl">{{ c.name }}</span>
            </button>
          }
        </div>
        <input #nameField class="field g-field bd-name" type="text" [attr.dir]="name() ? 'auto' : 'rtl'" enterkeyhint="done" autocomplete="off"
               placeholder="الوصف: رسوم خارج الدولة، صدقة…" aria-label="الوصف" maxlength="200"
               [value]="name()" (input)="setName(nameField.value)" (keydown.enter)="$event.preventDefault(); add()">
        @if (suggestions().length) {
          <div class="g-chips pc-sugg" role="group" aria-label="اقتراحات الوصف">
            @for (s of suggestions(); track s) {
              <button class="g-fchip" type="button" [attr.aria-pressed]="name() === s" (click)="setName(s)"><span dir="auto">{{ s }}</span></button>
            }
          </div>
        }
        <div class="g-dchips" role="group" aria-label="اليوم">
          <button class="g-dchip" type="button" [attr.aria-pressed]="date() === today()" (click)="setDate(today())">اليوم</button>
          @if (!cycleStart || yesterday() >= cycleStart) {
            <button class="g-dchip" type="button" [attr.aria-pressed]="date() === yesterday()" (click)="setDate(yesterday())">أمس</button>
          }
          <label class="g-dchip" [attr.data-on]="otherDate() ? '1' : '0'">
            <span dir="rtl">{{ otherDate() ? weekday(date()) : 'تاريخ آخر' }}</span>
            <input #dateField class="g-date-in" type="date" dir="ltr" aria-label="تاريخ آخر" [min]="cycleStart" [max]="today()" [value]="date()"
                   (click)="openPicker(dateField)" (change)="setDate(dateField.value)">
          </label>
        </div>
        @if (hint()) {
          <p class="pc-err" role="alert" dir="rtl">{{ hint() }}</p>
        }
        <div class="bd-edacts">
          <button class="g-btn primary" type="button" (click)="add()">أضف<app-icon name="chevL" [size]="16" [sw]="2.4" /></button>
          @if (editing()) {
            <button class="g-btn" type="button" (click)="cancelEdit()">رجوع</button>
          }
        </div>
      </div>
      @if (canLeave()) {
        <button class="g-btn bd-later" type="button" dir="rtl" [disabled]="busy()" (click)="save()">{{ laterText() }}</button>
      }
    } @else {
      <p class="bd-ok" dir="rtl"><app-icon name="check" [size]="16" [sw]="2.6" />تم تسجيل كل معاملات الـ {{ totalText }}</p>
      @if (hint()) {
        <p class="pc-err" role="alert" dir="rtl">{{ hint() }}</p>
      }
      <button class="g-btn primary bd-save" type="button" [disabled]="busy()" (click)="save()">{{ saveLabel() }}</button>
    }
  `,
})
export class BankDiffSheet {
  private readonly api = inject(Api);
  private readonly store = inject(ExpensesStore);
  private readonly sheets = inject(Sheets);
  private readonly toasts = inject(Toasts);
  private readonly gratitude = inject(Gratitude);

  protected readonly unit = AED;
  protected readonly money = money;

  /** The difference when the sheet opened; the server refuses the save if it changed since */
  private readonly diff = this.store.home()?.bankBalance?.diff ?? '0';
  /** The open cycle's first day: an operation before it would not count in this cycle */
  protected readonly cycleStart = this.store.home()?.bankBalance?.cycleStart ?? '';
  private readonly accountId = this.store.accountId();
  protected readonly income = Number(this.diff) < 0;
  protected readonly totalText = moneyText(Math.abs(Number(this.diff))).replace(AED, 'درهم');

  protected readonly today = computed(() => this.store.home()?.today ?? '');
  protected readonly yesterday = computed(() => (this.today() ? addDays(this.today(), -1) : ''));

  protected readonly lines = signal<SettleLine[]>([]);
  /** The line being changed and where it was, or null for a new one */
  protected readonly editing = signal<{ index: number; line: SettleLine } | null>(null);
  protected readonly left = computed(() => leftOf(this.diff, this.lines()));
  protected readonly added = computed(() => Math.abs(fils(this.diff)) - this.left());
  /** The operation being written shows until nothing is left */
  protected readonly open = computed(() => this.left() > 0 || !!this.editing());
  protected readonly number = computed(() => (this.editing()?.index ?? this.lines().length) + 1);
  protected readonly saveLabel = computed(() => settleLabel(this.lines().length, this.income));

  /** Some operations are added and something is left: save them, and leave the rest for later */
  protected readonly canLeave = computed(() => this.lines().length > 0 && this.left() > 0 && !this.editing());
  protected readonly laterText = computed(() => laterLabel(this.added(), this.left()));

  protected readonly amount = signal(this.plain(this.left()));
  protected readonly categoryId = signal<string | null>(null);
  protected readonly name = signal('');
  protected readonly date = signal(this.today());
  protected readonly otherDate = computed(() => this.date() !== this.today() && this.date() !== this.yesterday());
  protected readonly suggestions = signal<string[]>([]);
  protected readonly hint = signal('');
  protected readonly badAmount = signal(false);
  protected readonly busy = signal(false);

  private readonly order = signal<string[]>([]);
  /** The visible categories, most used first, as in the entry sheet (R-ENT-15) */
  protected readonly categories = computed(() => {
    const order = this.order();
    const rank = (id: string) => (order.indexOf(id) < 0 ? order.length : order.indexOf(id));
    return this.store.categories().filter((c) => !c.isHidden).sort((a, b) => rank(a.id) - rank(b.id) || a.sortOrder - b.sortOrder);
  });

  private readonly amountField = viewChild<ElementRef<HTMLInputElement>>('amountField');

  constructor() {
    // an operation joins the list, the next one opens, the last one closes (D-57)
    smoothRoom(() => [this.lines(), this.open(), this.editing(), this.suggestions(), this.hint()], '.bd-sum, .bd-lines, .bd-ed, .bd-edacts');
    const budgetId = this.store.budgetId();
    if (budgetId) void this.api.quick(budgetId).then((q) => this.order.set(q.categoryOrder), () => undefined);
    // The description's suggestions follow the category; one suggestion alone is taken (D-20)
    effect(() => {
      const categoryId = this.categoryId();
      if (!categoryId || !budgetId) {
        this.suggestions.set([]);
        return;
      }
      void this.api.suggestions(budgetId, categoryId).then((r) => {
        if (categoryId !== this.categoryId()) return;
        this.suggestions.set(r.suggestions);
        if (r.suggestions.length === 1 && !this.name().trim()) this.name.set(r.suggestions[0]);
      }, () => this.suggestions.set([]));
    });
  }

  protected fmt(f: number): string {
    return formatMoney(money(f));
  }

  protected cat(id: string) {
    return this.store.catOf(id);
  }

  protected day(d: string): string {
    return dayLabel(d, this.today());
  }

  protected weekday(d: string): string {
    return parseDate(d) ? weekdayDate(d) : 'تاريخ آخر';
  }

  protected setAmount(v: string): void {
    this.amount.set(v);
    this.badAmount.set(false);
    this.hint.set('');
  }

  protected pick(id: string): void {
    this.categoryId.set(id);
    this.hint.set('');
  }

  protected setName(v: string): void {
    this.name.set(v);
    this.hint.set('');
  }

  protected setDate(d: string): void {
    if (!parseDate(d) || d > this.today()) return;
    if (this.cycleStart && d < this.cycleStart) {
      this.hint.set('اختر يومًا من الدورة الحالية (من ' + this.weekday(this.cycleStart) + ').');
      return;
    }
    this.date.set(d);
    this.hint.set('');
  }

  protected openPicker(input: HTMLInputElement): void {
    try {
      input.showPicker?.();
    } catch {
      // The native tap already opens it
    }
  }

  /** "أضف": the operation joins the list, and the next one opens with what is left. */
  protected add(): void {
    const amount = parseEntryAmount(this.amount());
    if (amount === null) return this.refuse('أدخل مبلغًا صحيحًا أكبر من صفر.', true);
    if (fils(amount) > this.left()) return this.refuse('المبلغ أكبر من الباقي (' + moneyText(money(this.left())) + ').', true);
    const categoryId = this.categoryId();
    if (!categoryId) return this.refuse('اختر فئة.');
    const name = this.name().trim();
    if (!name) return this.refuse('اكتب وصف');

    const line: SettleLine = { amount, categoryId, name, entryDate: this.date() };
    const at = this.editing()?.index ?? this.lines().length;
    this.lines.update((ls) => [...ls.slice(0, at), line, ...ls.slice(at)]);
    this.editing.set(null);
    this.fresh();
  }

  /** Tapping an operation opens it again; what was being written is dropped. */
  protected edit(index: number): void {
    const back = this.editing();
    const lines = back ? this.restored(back) : this.lines();
    const line = lines[index];
    if (!line) return;
    this.lines.set(lines.filter((_, i) => i !== index));
    this.editing.set({ index, line });
    this.amount.set(this.plain(fils(line.amount)));
    this.categoryId.set(line.categoryId);
    this.name.set(line.name);
    this.date.set(line.entryDate);
    this.hint.set('');
    this.badAmount.set(false);
  }

  protected cancelEdit(): void {
    const back = this.editing();
    if (!back) return;
    this.lines.set(this.restored(back));
    this.editing.set(null);
    this.fresh();
  }

  protected remove(index: number): void {
    const wasOpen = this.open();
    this.lines.update((ls) => ls.filter((_, i) => i !== index));
    if (this.editing() && this.editing()!.index > index) {
      this.editing.update((e) => (e ? { ...e, index: e.index - 1 } : e));
    }
    if (!wasOpen) this.fresh();
    else if (!this.editing()) this.amount.set(this.plain(this.left()));
  }

  protected async save(): Promise<void> {
    if (this.busy() || !this.accountId) return;
    this.busy.set(true);
    this.hint.set('');
    try {
      const res = await this.api.settleBankBalance(this.accountId, this.diff, this.lines());
      this.sheets.close();
      this.store.refresh();
      this.gratitude.added(this.left() > 0 ? 'سُجّل جزء من الفرق' : 'سُجّل الفرق', money(this.added()));
      if (res.balance) this.toasts.show('باقي فرق عن البنك: ', { money: String(Math.abs(Number(res.balance.diff))) });
      // what was left is what was skipped before, and it left the bank: the bar on home says so (B-26)
      else if (this.left() > 0) this.toasts.show('البنك والتطبيق متساويين الآن');
    } catch (e) {
      this.hint.set((e as ApiError).message);
      // the difference changed since the sheet opened (a new message): home shows the new one
      if ((e as ApiError).code === 'SRV-011-E005') this.store.refresh();
    } finally {
      this.busy.set(false);
    }
  }

  private restored(back: { index: number; line: SettleLine }): SettleLine[] {
    const ls = this.lines();
    return [...ls.slice(0, back.index), back.line, ...ls.slice(back.index)];
  }

  /** A new operation: what is left, today, no category or description yet. */
  private fresh(): void {
    this.amount.set(this.plain(this.left()));
    this.categoryId.set(null);
    this.name.set('');
    this.date.set(this.today());
    this.hint.set('');
    this.badAmount.set(false);
    if (this.left() > 0) setTimeout(() => this.amountField()?.nativeElement.focus(), 0);
  }

  private refuse(message: string, amount = false): void {
    this.hint.set(message);
    if (amount) {
      this.badAmount.set(false);
      requestAnimationFrame(() => this.badAmount.set(true));
    }
  }

  /** Fils to what the field shows: "9", "3.21" */
  private plain(f: number): string {
    return f > 0 ? String(Number(money(f))) : '';
  }
}
