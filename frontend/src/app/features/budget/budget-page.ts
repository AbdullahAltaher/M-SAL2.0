import { ApplicationRef, ChangeDetectionStrategy, Component, ElementRef, Injector, computed, effect, inject, signal, untracked } from '@angular/core';

import { ApiError } from '../../core/api/api-error';
import { BudgetsStore } from '../../core/data/budgets-store';
import { CardPhoto, CardPhotos, budgetPhotoKey } from '../../core/photos/card-photos';
import { parseLedgerAmount, toLatinDigits } from '../../core/util/amounts';
import { CardPhotoSheet } from '../../shared/components/card-photo-sheet';
import { CountTo } from '../../shared/components/count-to';
import { Icon } from '../../shared/components/icon';
import { SwipeAway } from '../../shared/directives/swipe-away';
import { slideCards } from '../../shared/motion/slide-cards';
import { Dialogs } from '../../shared/sheet/dialogs';
import { Sheets } from '../../shared/sheet/sheets';
import { Toasts } from '../../shared/toast/toast';
import { ImportExport } from '../settings/import-export';
import { LedgerGroup, LedgerItem, LedgerStore, displayRaw } from './ledger-store';

const NF = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
/** Folded groups, per device (a list of group ids), never under a "mizaniya" key (CLAUDE.md rule 15) */
const FOLDED = 'msal2.budget.folded';

type Tool = 'newMonth' | 'receipt' | 'export' | 'import';

/**
 * S-10: the monthly budget (M-SAL's renderAll, renderBlock and renderRow, R-BUD-01 to 06), in the
 * one glass identity (DESIGN.md D-05, D-06, D-14): the remaining card on top with the month,
 * the tools menu and the salary, then the groups as cards that fold. Fields are edited in place
 * and save on their own. Amount fields show what was typed while editing and the formatted
 * value after (R-BUD-03).
 */
@Component({
  selector: 'app-budget-page',
  imports: [Icon, CountTo, SwipeAway],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './budget-page.html',
  host: { '(document:pointerdown)': 'outside($event)' },
})
export class BudgetPage {
  protected readonly ledger = inject(LedgerStore);
  protected readonly io = inject(ImportExport);
  private readonly budgets = inject(BudgetsStore);
  private readonly dialogs = inject(Dialogs);
  private readonly sheets = inject(Sheets);
  private readonly toasts = inject(Toasts);
  private readonly app = inject(ApplicationRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** The amount field being edited ("salary" or an item id) shows the raw text */
  protected readonly focused = signal<string | null>(null);
  protected readonly toolsOpen = signal(false);
  private readonly folded = signal<ReadonlySet<string>>(readFolded());
  private readonly photos = inject(CardPhotos);
  /** This person's photo behind the card, kept on this device (D-15, D-26) */
  protected readonly photo = computed(() => {
    const id = this.ledger.state()?.id;
    return id ? this.photos.get(budgetPhotoKey(id)) : null;
  });

  /** "صُرف X من Y بنود" and the bar under it: the items marked as paid */
  protected readonly progress = computed(() => {
    const items = this.ledger.state()?.groups.flatMap((g) => g.items) ?? [];
    return { done: items.filter((i) => i.isDone).length, total: items.length };
  });

  /** Which groups and items there are, whatever is typed in them */
  private readonly shape = computed(() => this.ledger.state()?.groups.map((g) => g.id + ':' + g.items.map((i) => i.id)).join() ?? '');

  constructor() {
    // a group that folds or opens, an item or a group that is added or deleted: the cards slide, and
    // each item shows as its place is uncovered (D-58). It runs before the page is drawn again
    const injector = inject(Injector);
    effect(() => {
      this.shape();
      this.folded();
      const list = this.host.querySelector<HTMLElement>('.b-groups');
      if (list) untracked(() => slideCards(list, injector, '.b-ghead, .row, .b-gfoot, .tline.rest'));
    });
    effect(() => {
      this.budgets.currentId();
      void this.ledger.load().catch((e: ApiError) => this.toasts.show(e.message));
    });
  }

  protected shown(id: string, raw: string): string {
    return this.focused() === id ? raw : displayRaw(raw);
  }

  /** M-SAL's bindAmount: on focus the canonical text, selected. */
  protected focusAmount(id: string, raw: string, field: HTMLInputElement): void {
    this.focused.set(id);
    const p = parseLedgerAmount(raw);
    field.value = p.amount === null ? toLatinDigits(raw).trim() : (p.isApprox ? '~' : '') + p.amount;
    requestAnimationFrame(() => field.select());
  }

  /** Arabic digits become Latin while typing (R-GEN-04). */
  protected typed(field: HTMLInputElement): string {
    const v = toLatinDigits(field.value).replace(/٫/g, '.').replace(/٬/g, '');
    if (v !== field.value) field.value = v;
    return v;
  }

  protected blurAmount(id: string, field: HTMLInputElement): void {
    const p = parseLedgerAmount(field.value);
    const canonical = p.amount === null ? '' : (p.isApprox ? '~' : '') + p.amount;
    this.focused.set(null);
    if (id === 'salary') this.ledger.editSalary(canonical, true);
    else this.ledger.editAmount(id, canonical, true);
    field.value = displayRaw(canonical);
  }

  protected value(n: number | undefined): string {
    return NF.format(n ?? 0);
  }

  protected readonly plain = (n: number): string => NF.format(n);

  /** The fields inside the card are as wide as their text, so they read as text, not boxes. */
  protected fieldWidth(text: string, min: number): number {
    return Math.max(min, [...text].length + 1);
  }

  protected photoClass(p: CardPhoto | null): string {
    return p ? 'g-hero b-hero hero-photo ph-' + p.style : 'g-hero b-hero';
  }

  protected openPhoto(): void {
    const id = this.ledger.state()?.id;
    if (id) void this.sheets.open(CardPhotoSheet, 'صورة البطاقة', { photoKey: budgetPhotoKey(id) });
  }

  protected isOpen(groupId: string): boolean {
    return !this.folded().has(groupId);
  }

  protected toggle(groupId: string): void {
    const next = new Set(this.folded());
    if (!next.delete(groupId)) next.add(groupId);
    this.folded.set(next);
    try {
      localStorage.setItem(FOLDED, JSON.stringify([...next]));
    } catch {
      // private browsing: folded for this visit only
    }
  }

  /** A tap anywhere outside the tools button and its menu closes the menu. */
  protected outside(event: Event): void {
    if (this.toolsOpen() && !(event.target as Element | null)?.closest?.('.b-tools, .b-tools-menu')) this.toolsOpen.set(false);
  }

  protected async tool(name: Tool): Promise<void> {
    this.toolsOpen.set(false);
    switch (name) {
      case 'newMonth': return this.newMonth();
      case 'receipt': return this.receipt();
      case 'export': return this.io.export();
      case 'import': return this.io.pick();
    }
  }

  /** It goes the way it was dragged, and "تراجع" brings it back to its place (D-59) */
  protected deleteItem(item: LedgerItem, row: HTMLElement): void {
    row.dataset['swept'] = '1';
    const undo = this.ledger.deleteItem(item.id);
    if (!undo) return;
    const name = item.name.trim();
    this.toasts.show(name ? `حُذف «${name}»` : 'حُذف البند', { action: { label: 'تراجع', run: undo }, rise: 300 });
  }

  /** "2 من 3" beside a group's name */
  protected paid(g: LedgerGroup): { done: number; total: number } {
    return { done: g.items.filter((i) => i.isDone).length, total: g.items.length };
  }

  /** The new row shows and takes the focus inside the tap, so the iPhone opens its keyboard (D-58) */
  protected addItem(groupId: string): void {
    if (!this.isOpen(groupId)) this.toggle(groupId);
    const { id, saved } = this.ledger.addItem(groupId);
    this.app.tick();
    this.host.querySelector<HTMLInputElement>(`[data-row="${id}"] .name-input`)?.focus();
    saved.catch((e: ApiError) => this.toasts.show(e.message));
  }

  protected async addGroup(): Promise<void> {
    const id = await this.ledger.addGroup();
    if (id) this.focusLater(`[data-block="${id}"] .title-input`);
  }

  /** A group with content asks first (R-BUD-04). */
  protected async deleteGroup(g: LedgerGroup): Promise<void> {
    const hasContent = g.items.some((i) => i.name || i.raw);
    if (hasContent && !(await this.dialogs.confirm(`حذف المجموعة «${g.title || 'بدون اسم'}» وكل بنودها؟`, 'حذف المجموعة', 'حذف'))) return;
    await this.ledger.deleteGroup(g.id);
  }

  private async newMonth(): Promise<void> {
    const name = this.ledger.state()?.name ?? '';
    const ok = await this.dialogs.confirm(`شهر جديد لـ«${name}»؟ بتنمسح علامات الصرف ويتحدّث اسم الشهر، والبنود تبقى مثل ما هي.`, 'شهر جديد', 'شهر جديد');
    if (ok) await this.ledger.newMonth();
  }

  private async receipt(): Promise<void> {
    await this.ledger.flushAll();
    const { ReceiptSheet } = await import('../receipt/receipt-sheet');
    await this.sheets.open(ReceiptSheet, 'الإيصال', { kind: 'budget', budgetId: this.ledger.state()?.id ?? '' });
  }

  private focusLater(selector: string): void {
    setTimeout(() => this.host.querySelector<HTMLInputElement>(selector)?.focus(), 30);
  }
}

function readFolded(): ReadonlySet<string> {
  try {
    const ids = JSON.parse(localStorage.getItem(FOLDED) ?? '[]') as unknown;
    return new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}
