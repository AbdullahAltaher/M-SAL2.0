import { Injectable, computed, inject, signal } from '@angular/core';

import { Api } from '../../core/api/api';
import { ApiError } from '../../core/api/api-error';
import { Account, Category, Day, Entry, Home, Stats } from '../../core/api/models';
import { BudgetsStore } from '../../core/data/budgets-store';
import { showBadge } from '../../core/pwa/app-badge';
import { Toasts } from '../../shared/toast/toast';
import { AFTER_COIN_MS, Gratitude } from '../gratitude/gratitude';

/** What a missing category shows as (R-CAT). */
export const OTHER: Pick<Category, 'name' | 'emoji'> = { name: 'أخرى', emoji: '📦' };

/** A copy on the screen from the moment the row is let go (D-46): its own row, and the one it is of */
interface Copy {
  of: string;
  entry: Entry;
}
const COPY_KEY = 'copy-';
const addMoney = (a: string, b: string) => ((Math.round(Number(a) * 100) + Math.round(Number(b) * 100)) / 100).toFixed(2);

/**
 * The Expenses section's state (M-SAL's X and viewModel): the open budget's accounts and
 * categories, the current account, the selected cycle and the home data. All figures come from
 * the server (SCREENS.md section 6).
 */
@Injectable({ providedIn: 'root' })
export class ExpensesStore {
  private readonly api = inject(Api);
  private readonly budgets = inject(BudgetsStore);
  private readonly toasts = inject(Toasts);
  private readonly gratitude = inject(Gratitude);

  readonly budgetId = computed(() => this.budgets.currentId());
  readonly accounts = signal<Account[]>([]);
  readonly categories = signal<Category[]>([]);
  readonly accountId = signal<string | null>(null);
  /** "latest", "none" or a cycle id (API.md SRV-001) */
  readonly cycleKey = signal('latest');
  readonly home = signal<Home | null>(null);
  /** Bumped after any change, so open views reload */
  readonly changed = signal(0);
  /** Bumped when a bank message was pasted (B-23), so the review page reloads its list */
  readonly pasted = signal(0);

  readonly activeAccounts = computed(() => this.accounts().filter((a) => !a.isArchived));
  readonly account = computed(() => this.accounts().find((a) => a.id === this.accountId()) ?? null);
  /** The selected cycle's key as the server resolved it ("none" or an id) */
  readonly selectedKey = computed(() => this.home()?.selected.key ?? null);

  private loadedFor: string | null = null;
  private budgetVersion = 0;

  /** Loads accounts and categories of the open budget (again when it changed). */
  async ensureLoaded(force = false): Promise<void> {
    const budgetId = this.budgetId();
    if (!budgetId || (!force && this.loadedFor === budgetId)) return;
    const [accounts, categories, budget] = await Promise.all([
      this.api.accounts(budgetId, true),
      this.api.categories(budgetId),
      this.api.budget(budgetId),
    ]);
    this.accounts.set(accounts);
    this.categories.set(categories);
    this.budgetVersion = budget.version;
    if (this.loadedFor !== budgetId) {
      this.cycleKey.set('latest');
      this.day.set(null);
    }
    this.loadedFor = budgetId;
    // M-SAL's curAccount: the last used one if still active, else the first active one
    const active = accounts.filter((a) => !a.isArchived);
    this.accountId.set((active.find((a) => a.id === budget.lastAccountId) ?? active[0] ?? accounts[0])?.id ?? null);
  }

  async loadHome(): Promise<void> {
    const accountId = this.accountId();
    if (!accountId) return;
    const home = await this.api.home(accountId, this.cycleKey());
    this.home.set(home);
    // The messages waiting for review stay on the app icon until reviewed (B-22)
    showBadge(home.pendingTotal ?? 0);
    this.prefetchStats();
  }

  /**
   * The statistics of the account and cycle on screen, fetched in the background after home
   * (D-43), so the statistics page shows them at once; it fetches them again behind. Kept in
   * memory only, never on the device.
   */
  readonly stats = signal<{ scope: string; stats: Stats } | null>(null);
  private statsTimer: ReturnType<typeof setTimeout> | null = null;

  /** "account|cycle", what statistics belong to */
  statsScope(): string | null {
    const accountId = this.accountId();
    const key = this.selectedKey();
    return accountId && key ? accountId + '|' + key : null;
  }

  private prefetchStats(): void {
    if (this.statsTimer) clearTimeout(this.statsTimer);
    // After home has drawn, so it never slows it down
    this.statsTimer = setTimeout(() => {
      const scope = this.statsScope();
      if (!scope) return;
      const [accountId, key] = scope.split('|');
      this.api.stats(accountId, key).then((stats) => {
        if (this.statsScope() === scope) this.stats.set({ scope, stats });
      }, () => undefined);
    }, 400);
  }

  catOf(id: string | null | undefined): Pick<Category, 'name' | 'emoji'> {
    return this.categories().find((c) => c.id === id) ?? OTHER;
  }

  /** The day chosen in the days strip (R-ENT-16), or null for today */
  readonly day = signal<string | null>(null);

  setCycle(key: string): void {
    this.dropSettled();
    this.cycleKey.set(key);
    this.day.set(null);
    this.changed.update((n) => n + 1);
  }

  /** Switches account and remembers it on the budget (M-SAL's switchAccount). */
  async switchAccount(id: string): Promise<void> {
    if (id === this.accountId()) return;
    this.dropSettled();
    this.accountId.set(id);
    this.cycleKey.set('latest');
    this.day.set(null);
    this.changed.update((n) => n + 1);
    const budgetId = this.budgetId();
    if (!budgetId) return;
    const saved = await this.api.patchBudget(budgetId, { lastAccountId: id, version: this.budgetVersion });
    this.budgetVersion = saved.version;
  }

  /** After a save: show the entry's account and cycle (M-SAL's jumpTo). */
  jumpTo(entry: Entry): void {
    this.dropSettled();
    this.goTo(entry);
  }

  private goTo(entry: Entry): void {
    const account = this.accounts().find((a) => a.id === entry.accountId);
    if (account && !account.isArchived && account.id !== this.accountId()) void this.switchAccount(account.id);
    if (entry.cycleKey) this.cycleKey.set(entry.cycleKey);
    this.changed.update((n) => n + 1);
  }

  /** The entry just added, whose row slides in at the top of the list (DESIGN.md D-10) */
  readonly fresh = signal<string | null>(null);
  private freshTimer: ReturnType<typeof setTimeout> | null = null;

  markFresh(entryId: string): void {
    this.fresh.set(entryId);
    if (this.freshTimer) clearTimeout(this.freshTimer);
    this.freshTimer = setTimeout(() => this.fresh.set(null), 1500);
  }

  refresh(): void {
    this.dropSettled();
    this.changed.update((n) => n + 1);
  }

  async reloadLists(): Promise<void> {
    await this.ensureLoaded(true);
    this.refresh();
  }

  /** A soft delete with "undo" (R-ENT-09). */
  async remove(entry: Entry): Promise<void> {
    await this.api.deleteEntry(entry.id);
    this.refresh();
    this.toasts.show(`حُذف «${entry.name || this.catOf(entry.categoryId).name}»`, {
      action: { label: 'تراجع', run: () => void this.api.restoreEntry(entry.id).then(() => this.refresh()) },
    });
  }

  /** Copies made here, shown in the lists until the server's lists hold them (D-46) */
  private readonly copies = signal<Copy[]>([]);
  /** A copy's id from the server to the key its row was born with, so the row stays the same one */
  private readonly keys = new Map<string, string>();
  private copied = 0;
  /** Copies undone here: out of the lists at once, while the server deletes them */
  private readonly undone = signal<ReadonlySet<string>>(new Set());
  /** Called just before a copy joins or leaves the lists, for the rows to slide (row-motion.ts) */
  readonly beforeShift = new Set<() => void>();

  /** What a list tracks an entry by */
  keyOf(id: string): string {
    return this.keys.get(id) ?? id;
  }

  /** A copy the server has not answered yet: it cannot be opened or dragged */
  isCopying(id: string): boolean {
    return id.startsWith(COPY_KEY);
  }

  /** The copies belong to today, so they show in the cycle it is in */
  private readonly shownCopies = computed(() => {
    const home = this.home();
    const cycle = home?.selected.cycle;
    if (!home || !cycle?.isOpen || cycle.startDate > home.today) return [];
    return this.copies().filter((c) => c.entry.accountId === home.account.id);
  });

  /** The last entries of the home screen, with the copies the server's list does not hold yet */
  readonly recent = computed(() => {
    const list = (this.home()?.recent ?? []).filter((e) => !this.undone().has(e.id));
    const extra = this.shownCopies().map((c) => c.entry).filter((e) => !list.some((x) => x.id === e.id));
    if (!extra.length) return list;
    const at = list.findIndex((e) => e.entryDate <= extra[0].entryDate);
    const before = at < 0 ? list.length : at;
    // the server sends the last five
    return [...list.slice(0, before), ...extra, ...list.slice(before)].slice(0, Math.max(5, list.length));
  });

  /** A cycle's days with those copies in today; in a filtered list, only copies of what it shows. */
  withCopies(server: Day[], filtered: boolean): Day[] {
    const days = this.undone().size ? server.map((d) => this.withoutUndone(d)).filter((d) => d.entries.length) : server;
    const ids = new Set(days.flatMap((d) => d.entries.map((e) => e.id)));
    const extra = this.shownCopies().filter((c) => !ids.has(c.entry.id) && (!filtered || ids.has(c.of))).map((c) => c.entry);
    if (!extra.length) return days;
    const date = extra[0].entryDate;
    const at = days.findIndex((d) => d.date <= date);
    const day = at >= 0 && days[at].date === date ? days[at] : { date, spent: '0', extra: '0', entries: [] };
    const sum = (start: string, type: Entry['type']) => extra.filter((e) => e.type === type).reduce((t, e) => addMoney(t, e.amount), start);
    const merged: Day = { date, spent: sum(day.spent, 'EXPENSE'), extra: sum(day.extra, 'INCOME'), entries: [...extra, ...day.entries] };
    const before = at < 0 ? days.length : at;
    return [...days.slice(0, before), merged, ...days.slice(day === days[at] ? before + 1 : before)];
  }

  private withoutUndone(day: Day): Day {
    const out = day.entries.filter((e) => this.undone().has(e.id));
    if (!out.length) return day;
    const less = (start: string, type: Entry['type']) => out.filter((e) => e.type === type).reduce((t, e) => addMoney(t, '-' + e.amount), start);
    return { ...day, spent: less(day.spent, 'EXPENSE'), extra: less(day.extra, 'INCOME'), entries: day.entries.filter((e) => !out.includes(e)) };
  }

  private shift(change: (list: Copy[]) => Copy[]): void {
    this.beforeShift.forEach((run) => run());
    this.copies.update(change);
  }

  /** Any later change reloads the lists, and they are right without help */
  private dropSettled(): void {
    if (this.copies().some((c) => !this.isCopying(c.entry.id))) this.copies.update((list) => list.filter((c) => this.isCopying(c.entry.id)));
  }

  /**
   * A copy dated today, with "undo" (R-ENT-07). It is in the list at once, under the returned key,
   * while the server saves it (D-46); if that fails it leaves again, and `done` gives the reason.
   */
  duplicate(entry: Entry): { key: string; done: Promise<void> } {
    const key = COPY_KEY + ++this.copied;
    const now = new Date().toISOString();
    const copy: Entry = { ...entry, id: key, entryDate: this.home()?.today ?? entry.entryDate, createdAt: now, updatedAt: now, version: 0 };
    this.shift((list) => [{ of: entry.id, entry: copy }, ...list]);
    return { key, done: this.saveCopy(entry, key) };
  }

  private async saveCopy(entry: Entry, key: string): Promise<void> {
    const started = performance.now();
    const leave = () => this.shift((list) => list.filter((c) => this.keyOf(c.entry.id) !== key));
    const request = this.api.duplicateEntry(entry.id);
    let saved: string | null = null;
    let undone = false;
    const hide = (id: string) => this.undone.update((ids) => new Set(ids).add(id));
    const undo = async () => {
      undone = true;
      leave();
      if (saved) hide(saved);
      this.gratitude.close();
      const made = await request.catch(() => null);
      if (!made) return;
      hide(made.id);
      await this.api.purgeEntry(made.id).catch((e: ApiError) => {
        this.undone.update((ids) => new Set([...ids].filter((id) => id !== made.id)));
        this.toasts.show(e.message);
      });
      this.refresh();
    };
    this.toasts.show('نُسخ بتاريخ اليوم: ', { money: entry.amount, action: { label: 'تراجع', run: () => void undo() } });

    let made: Entry;
    try {
      made = await request;
    } catch (e) {
      if (undone) return;
      leave();
      throw e;
    }
    if (undone) return;
    saved = made.id;
    this.keys.set(made.id, key);
    this.copies.update((list) => list.map((c) => (c.entry.id === key ? { ...c, entry: made } : c)));
    this.goTo(made);
    // The thanks card waits until the copy has landed and been seen
    this.gratitude.added(made.type === 'INCOME' ? 'أُضيف دخل' : 'أُضيف', made.amount,
      Math.max(300, AFTER_COIN_MS + 250 - (performance.now() - started)));
  }
}
