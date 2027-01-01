import { ChangeDetectionStrategy, Component, ElementRef, OnInit, computed, effect, inject, input, signal, viewChild } from '@angular/core';

import { Api } from '../../core/api/api';
import { ApiError } from '../../core/api/api-error';
import { Cycle, Entry, EntryInput, EntryType, NameDetails, QuickPicks } from '../../core/api/models';
import { SessionStore } from '../../core/session/session-store';
import { parseEntryAmount, toLatinDigits } from '../../core/util/amounts';
import { addDays, dayLabel, fullArabicDate, parseDate, shortArabicDate } from '../../core/util/dates';
import { AED } from '../../core/util/money';
import { Icon } from '../../shared/components/icon';
import { Collapse } from '../../shared/directives/collapse';
import { smoothRoom } from '../../shared/motion/smooth-room';
import { SHEET_CLOSE_MS, Sheets } from '../../shared/sheet/sheets';
import { Toasts } from '../../shared/toast/toast';
import { Gratitude, NUMBERS_SEEN_MS } from '../gratitude/gratitude';
import { flyCoin, untilCoinLands } from './coin-flight';
import { DetailField, detailsOf } from './detail-field';
import { EntrySheets } from './entry-sheets';
import { ExpensesStore } from './expenses-store';

/** Typing the description does not draw the same options again */
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** The coin leaves when the sheet is most of the way down (D-49) */
const COIN_AFTER_MS = 240;

/**
 * SH-01: a new entry or an edit (SCREENS.md 4.1, M-SAL's openEntrySheet), with fewer steps
 * (DESIGN.md D-20): one-tap shortcuts that save at once (R-ENT-14), the amount typed on a keypad
 * inside the sheet so the iPhone keyboard never covers it, the categories in one row by use
 * (R-ENT-15), and the description picked from suggestions. The keyboard opens only for "+ اكتب
 * وصف". The description stays required (R-ENT-02).
 */
@Component({
  selector: 'app-entry-sheet',
  imports: [Icon, Collapse, DetailField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './entry-sheet.html',
})
export class EntrySheet implements OnInit {
  private readonly api = inject(Api);
  private readonly store = inject(ExpensesStore);
  private readonly sheets = inject(Sheets);
  private readonly toasts = inject(Toasts);
  private readonly gratitude = inject(Gratitude);
  private readonly entrySheets = inject(EntrySheets);
  /** "الصق رسالة البنك" for a message the shortcut missed (B-23) */
  protected readonly canPaste = inject(SessionStore).can('SRV-011', true);

  readonly editing = input<Entry | null>(null);
  readonly presetType = input<EntryType>('EXPENSE');
  /** What was being saved when the save failed, and why */
  readonly draft = input<EntryInput | null>(null);
  readonly failed = input('');

  protected readonly unit = AED;
  protected readonly today = inject(SessionStore).today() ?? '';
  protected readonly yesterday = this.today ? addDays(this.today, -1) : '';

  protected readonly type = signal<EntryType>('EXPENSE');
  protected readonly amount = signal('');
  protected readonly categoryId = signal<string | null>(null);
  protected readonly name = signal('');
  /** Optional, under the description (D-60) */
  protected readonly detail = signal('');
  protected readonly date = signal(this.today);
  protected readonly accountId = signal<string | null>(null);
  protected readonly hint = signal('');
  protected readonly bad = signal(false);
  /** The description field has the keyboard: the keypad steps aside */
  protected readonly typing = signal(false);
  protected readonly datesOpen = signal(false);
  private readonly quick = signal<QuickPicks | null>(null);
  protected readonly keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'];
  protected readonly suggestions = signal<string[]>([]);
  private readonly details = signal<NameDetails[]>([]);
  protected readonly detailOptions = computed(() => detailsOf(this.details(), this.name()), { equal: sameList });
  protected readonly cycles = signal<Cycle[]>([]);
  protected readonly busy = signal(false);

  protected readonly multi = computed(() => this.store.activeAccounts().length > 1);
  protected readonly accountChoices = computed(() =>
    this.store.accounts().filter((a) => !a.isArchived || a.id === this.accountId()));
  /** By use, then the person's order (R-ENT-15); a hidden one only when the edited entry has it (4.1 point 8) */
  protected readonly orderedCategories = computed(() => {
    const shown = this.store.categories().filter((c) => !c.isHidden || c.id === this.editing()?.categoryId);
    const order = this.quick()?.categoryOrder ?? [];
    const rank = (id: string) => (order.indexOf(id) < 0 ? order.length : order.indexOf(id));
    return [...shown].sort((a, b) => rank(a.id) - rank(b.id) || a.sortOrder - b.sortOrder);
  });
  /** Only when adding an expense (R-ENT-14) */
  protected readonly shortcuts = computed(() =>
    this.editing() || this.type() !== 'EXPENSE' ? [] : this.quick()?.shortcuts ?? []);
  protected readonly dateLabel = computed(() => {
    const d = this.date();
    return d === this.today ? 'اليوم' : d === this.yesterday ? 'أمس' : this.shortDate(d);
  });
  protected readonly canSave = computed(() =>
    parseEntryAmount(this.amount()) !== null && !!this.categoryId() && this.name().trim() !== '');
  protected readonly amountWidth = computed(() => Math.max(2, this.amount().length + 0.6) + 'ch');
  protected readonly otherDate = computed(() => this.date() !== this.today && this.date() !== this.yesterday);
  protected readonly note = computed(() => this.dateNote());

  private readonly amountField = viewChild<ElementRef<HTMLInputElement>>('amountField');
  private readonly nameField = viewChild<ElementRef<HTMLInputElement>>('nameField');

  constructor() {
    // Suggestions, shortcuts, a message: what is under them slides (D-57). The keypad leaves at
    // once as the iPhone's keyboard rises over it, and comes back calmly
    smoothRoom(() => {
      this.suggestions();
      this.shortcuts();
      this.orderedCategories();
      this.type();
      this.hint();
      this.note();
      return !this.typing();
    }, '.g-col > .g-sec, .es-sugg, .es-cats, .g-savebar');
    effect(() => {
      const id = this.accountId();
      if (id) void this.api.cycles(id).then((r) => this.cycles.set(r.cycles));
    });
  }

  ngOnInit(): void {
    const e = this.editing();
    const d = this.draft();
    if (d) {
      // A save that failed after the sheet closed: everything as it was, with the reason
      this.type.set(d.type);
      this.amount.set(String(Number(d.amount)));
      this.categoryId.set(d.categoryId);
      this.name.set(d.name);
      this.detail.set(d.detail ?? '');
      this.date.set(d.entryDate);
      this.accountId.set(d.accountId);
      this.hint.set(this.failed());
      void this.loadSuggestions();
    } else if (e) {
      this.type.set(e.type);
      this.amount.set(String(Number(e.amount)));
      this.categoryId.set(e.categoryId);
      this.name.set(e.name || this.store.catOf(e.categoryId).name);
      this.detail.set(e.detail ?? '');
      this.date.set(e.entryDate);
      this.accountId.set(e.accountId);
      void this.loadSuggestions();
    } else {
      this.type.set(this.presetType());
      this.accountId.set(this.store.accountId());
      // the day chosen in the days strip (R-ENT-04, R-ENT-16)
      const day = this.store.day();
      if (day) this.date.set(day);
    }
    this.setTitle();
    const budgetId = this.store.budgetId();
    if (budgetId) void this.api.quick(budgetId).then((q) => this.quick.set(q)).catch(() => undefined);
  }

  protected setType(t: EntryType): void {
    this.type.set(t);
    this.setTitle();
  }

  /** The keypad: digits, one point, two decimals at most, and delete. */
  protected press(key: string): void {
    const now = this.amount();
    let next: string;
    if (key === 'back') next = now.slice(0, -1);
    else if (key === '.') next = now.includes('.') ? now : (now || '0') + '.';
    else if (now.includes('.') && now.split('.')[1].length >= 2) return;
    else if (!now.includes('.') && now.replace(/^0+/, '').length >= 9) return;
    else next = now === '0' ? key : now + key;
    this.amount.set(next);
    this.hint.set('');
  }

  /** Arabic digits become Latin while typing (4.1 point 2), from a hardware keyboard. */
  protected onAmount(value: string, field: HTMLInputElement): void {
    const n = toLatinDigits(value).replace(/٫/g, '.').replace(/،/g, ',');
    if (n !== value) field.value = n;
    this.amount.set(n);
    this.hint.set('');
  }

  /** Enter in the amount moves to the description once a category is chosen (4.1 point 3). */
  protected amountEnter(event: Event): void {
    event.preventDefault();
    if (this.categoryId()) this.nameField()?.nativeElement.focus();
    else (event.target as HTMLInputElement).blur();
  }

  protected pick(id: string): void {
    if (id === this.categoryId()) return;
    this.categoryId.set(id);
    this.hint.set('');
    void this.loadSuggestions(true);
  }

  /** The keypad comes back, but not under a sheet that is going down: it would jump up by its height */
  protected doneTyping(): void {
    if (!this.sheets.closing()) this.typing.set(false);
  }

  protected onName(value: string): void {
    this.name.set(value);
    this.bad.set(false);
    this.hint.set('');
  }

  protected useSuggestion(n: string): void {
    this.onName(n);
  }

  /** "18.00" shows as "18" on a shortcut */
  protected plain(amount: string): string {
    return String(Number(amount));
  }

  /** One tap saves it, then "تراجع" removes it for good (R-ENT-14). */
  protected saveShortcut(s: QuickPicks['shortcuts'][number]): void {
    if (this.busy()) return;
    this.send({
      type: 'EXPENSE', amount: s.amount, name: s.name, detail: s.detail ?? '', categoryId: s.categoryId,
      entryDate: this.date(), accountId: this.accountId() ?? '',
    }, null, true);
  }

  /** In the tap: the clipboard is read, then the paste sheet takes this one's place (B-23). */
  protected pasteSms(): void {
    void this.entrySheets.pasteSms();
  }

  protected setDate(d: string): void {
    if (d) this.date.set(d);
  }

  protected openPicker(input: HTMLInputElement): void {
    try {
      input.showPicker?.();
    } catch {
      // The native tap already opens it
    }
  }

  protected shortDate(d: string): string {
    return parseDate(d) ? shortArabicDate(d) : 'تاريخ آخر';
  }

  /** Checked in the order of R-ENT-02, with M-SAL's messages. */
  protected commit(): void {
    if (this.busy()) return;
    const amount = parseEntryAmount(this.amount());
    if (amount === null) {
      this.hint.set('أدخل مبلغًا صحيحًا أكبر من صفر.');
      this.amountField()?.nativeElement.focus();
      return;
    }
    const categoryId = this.categoryId();
    if (!categoryId) {
      this.hint.set('اختر تصنيفًا.');
      return;
    }
    const name = this.name().trim();
    if (!name) {
      this.hint.set('اكتب وصف');
      // Restart the shake each time (4.1 point 5)
      this.bad.set(false);
      requestAnimationFrame(() => this.bad.set(true));
      this.nameField()?.nativeElement.focus();
      return;
    }
    if (!parseDate(this.date())) {
      this.hint.set('تاريخ غير صالح.');
      return;
    }
    const body: EntryInput = {
      type: this.type(), amount, name, detail: this.detail().trim(), categoryId, entryDate: this.date(), accountId: this.accountId() ?? '',
    };
    this.send(body, this.editing(), false);
  }

  /**
   * The sheet closes at the tap and the coin flies at once; the save runs meanwhile, so the
   * server's answer (0.15 to 0.3s on the phone) is hidden by the motion (2026-11-29). If it fails
   * (no connection, changed on another device), the sheet opens again as it was, with the reason.
   */
  private send(body: EntryInput, editing: Entry | null, undoable: boolean): void {
    this.busy.set(true);
    const started = performance.now();
    const request = editing
      ? this.api.patchEntry(editing.id, { ...body, version: editing.version })
      : this.api.createEntry(this.store.budgetId() ?? '', body);
    this.sheets.close();
    // a coin from + to the account card, then its numbers count down (DESIGN.md D-10, D-24)
    if (!editing && body.type === 'EXPENSE') {
      flyCoin(document.querySelector('.xbar .fab'), document.querySelector('app-home-view .g-hero'), COIN_AFTER_MS);
    }
    request.then(
      (saved) => this.afterSave(saved, editing, undoable, performance.now() - started),
      (error: ApiError) => void this.entrySheets.retry(body, editing, error.message),
    );
  }

  private afterSave(saved: Entry, editing: Entry | null, undoable: boolean, waited: number): void {
    this.store.jumpTo(saved);
    // One thing at a time (D-49): the sheet goes down, the coin lands, then the message
    const calm = Math.max(untilCoinLands(), SHEET_CLOSE_MS - waited, 0);
    if (!editing) {
      this.store.markFresh(saved.id);
      // Thanks after every entry added (D-42), once the numbers have been seen to change
      this.gratitude.added(saved.type === 'INCOME' ? 'أُضيف دخل' : 'أُضيف', saved.amount, calm + NUMBERS_SEEN_MS);
    }
    const accName = this.store.accounts().find((a) => a.id === saved.accountId)?.name;
    const label = editing ? 'حُفظ التعديل: ' : saved.type === 'INCOME' ? 'أُضيف دخل: ' : 'أُضيف: ';
    const suffix = this.multi() && accName ? ' · ' + accName : undefined;
    setTimeout(() => this.toasts.show(label, {
      money: saved.amount,
      suffix,
      action: undoable ? { label: 'تراجع', run: () => void this.api.purgeEntry(saved.id).then(() => this.store.refresh()) } : undefined,
    }), calm);
  }

  private setTitle(): void {
    this.sheets.setTitle(this.editing() ? 'تعديل' : this.type() === 'INCOME' ? 'دخل جديد' : 'مصروف جديد');
  }

  /** With a new category and no description yet, a single suggestion is taken at once (D-20). */
  private async loadSuggestions(pickSingle = false): Promise<void> {
    const categoryId = this.categoryId();
    const budgetId = this.store.budgetId();
    if (!categoryId || !budgetId) return;
    try {
      const { suggestions: list, details } = await this.api.suggestions(budgetId, categoryId);
      if (categoryId !== this.categoryId()) return;
      this.details.set(details ?? []);
      this.suggestions.set(list);
      if (pickSingle && list.length === 1 && !this.name().trim()) this.onName(list[0]);
    } catch {
      this.suggestions.set([]);
      this.details.set([]);
    }
  }

  /** Where the entry will land (R-ENT-04). */
  private dateNote(): { text: string; cls: string } {
    const d = this.date();
    if (!parseDate(d)) return { text: 'تاريخ غير صالح، اختر تاريخًا صحيحًا.', cls: 'bad' };
    const cycles = [...this.cycles()].sort((a, b) => (a.startDate < b.startDate ? -1 : 1));
    const owner = [...cycles].reverse().find((c) => c.startDate <= d);
    let where: string;
    if (owner) where = 'ضمن الدورة: ' + shortArabicDate(owner.startDate) + ' ← ' + (owner.lastDay ? shortArabicDate(owner.lastDay) : 'الآن');
    else where = cycles.length ? 'قبل أول دورة، ستظهر في «بدون دورة»' : 'لا توجد دورات بعد، ستظهر في «بدون دورة»';
    if (d === this.today) return { text: 'التاريخ: اليوم · ' + where, cls: '' };
    const day = dayLabel(d, this.today);
    const full = fullArabicDate(d);
    return { text: 'سيُسجَّل بتاريخ: ' + day + (day === full ? '' : ' (' + full + ')') + ' · ' + where, cls: 'warn' };
  }
}
