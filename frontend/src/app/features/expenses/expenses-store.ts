import { Injectable, computed, inject, signal } from '@angular/core';

import { Api } from '../../core/api/api';
import { ApiError } from '../../core/api/api-error';
import { Account, Category, Day, Entry, Home, Stats } from '../../core/api/models';
import { BudgetsStore } from '../../core/data/budgets-store';
import { showBadge } from '../../core/pwa/app-badge';
import { Toasts } from '../../shared/toast/toast';
import { Gratitude } from '../gratitude/gratitude';
import { untilCoinLands } from './coin-flight';
import { daysWith, recentWith } from './day-lists';

/** What a missing category shows as (R-CAT). */
export const OTHER: Pick<Category, 'name' | 'emoji'> = { name: 'أخرى', emoji: '📦' };

/**
 * An entry shown before the server's lists hold it: a copy from the moment its row is let go
 * (D-46), with the entry it is of; or a deleted one brought back by "undo" (D-47), with the
 * account and cycle it was deleted in.
 */
interface Extra {
  entry: Entry;
  of?: string;
  scope?: string | null;
}
const COPY_KEY = 'copy-';
/** From letting go of a copied row until it has landed and been seen (D-46) */
const COPY_SEEN_MS = 1900;
/** The message rises when the copy is landing, or the deleted row has gone (D-52); "undo" works before */
const COPIED_TOAST_MS = 600;
const DELETED_TOAST_MS = 360;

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
    const load = ++this.homeLoads;
    const key = this.cycleKey();
    const home = await this.api.home(accountId, key);
    // The numbers change as the coin lands on them, not while it is in the air (D-49)
    const wait = untilCoinLands();
    if (wait) await new Promise((r) => setTimeout(r, wait));
    // A later answer is shown already, or another account or cycle was chosen meanwhile
    if (load < this.homeShown || accountId !== this.accountId() || key !== this.cycleKey()) return;
    this.homeShown = load;
    // Rows that join or leave the list on screen slide, they do not jump (D-47)
    const now = this.home();
    if (now?.account.id === home.account.id && now.selected.key === home.selected.key) {
      const bars = (h: Home) => [h.pendingCount > 0, !!h.bankBalance, !!h.skippedGone].join();
      if (bars(now) !== bars(home)) this.beforeShift.forEach((run) => run());
      else this.glide(this.recent(), this.recentOf(home));
    }
    this.home.set(home);
    this.homeWaiters.forEach((run) => run(load));
    // The messages waiting for review stay on the app icon until reviewed (B-22)
    showBadge(home.pendingTotal ?? 0);
    this.prefetchStats();
  }

  private homeLoads = 0;
  private homeShown = 0;
  private readonly homeWaiters = new Set<(load: number) => void>();

  /**
   * The next home data to arrive, for a page that opens home after a change: home then shows the
   * new figures from its first frame, and nothing moves on it (D-48). A slow answer is not waited
   * for longer than this. Ask before the change.
   */
  nextHome(maxMs: number): Promise<void> {
    const before = this.homeLoads;
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        this.homeWaiters.delete(arrived);
        resolve();
      };
      // not one already on its way, asked for before the change
      const arrived = (load: number) => load > before && finish();
      const timer = setTimeout(finish, maxMs);
      this.homeWaiters.add(arrived);
    });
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
    this.reload();
  }

  /** Fresh lists and figures, keeping what was just done here on the screen until they come */
  private reload(): void {
    this.changed.update((n) => n + 1);
  }

  async reloadLists(): Promise<void> {
    await this.ensureLoaded(true);
    this.refresh();
  }

  /** Entries shown before the server's lists hold them */
  private readonly extras = signal<Extra[]>([]);
  /** Deleted or undone here: out of the lists at once, while the server does it */
  private readonly hidden = signal<ReadonlySet<string>>(new Set());
  /** Of those, the ones the server has done: the next lists are right without help */
  private readonly done = new Set<string>();
  /** A copy's id from the server to the key its row was born with, so the row stays the same one */
  private readonly keys = new Map<string, string>();
  private copied = 0;
  /** Called just before a row joins or leaves the lists, for the rows to slide (row-motion.ts) */
  readonly beforeShift = new Set<() => void>();
  /** The keys of rows brought back by "undo": they slide in the way they left */
  readonly cameBack = new Set<string>();

  /** What a list tracks an entry by */
  keyOf(id: string): string {
    return this.keys.get(id) ?? id;
  }

  /** A copy the server has not answered yet: it cannot be opened or dragged */
  isCopying(id: string): boolean {
    return id.startsWith(COPY_KEY);
  }

  /** Copies belong to today, so they show in the cycle it is in; the others where they were deleted */
  private extrasOf(home: Home | null): Extra[] {
    const cycle = home?.selected.cycle;
    if (!home) return [];
    const hasToday = !!cycle?.isOpen && cycle.startDate <= home.today;
    const scope = home.account.id + '|' + home.selected.key;
    return this.extras().filter((x) => (x.of ? hasToday && x.entry.accountId === home.account.id : x.scope === scope));
  }

  private recentOf(home: Home | null): Entry[] {
    return recentWith(home?.recent ?? [], this.extrasOf(home).map((x) => x.entry), this.hidden());
  }

  /** The last entries of the home screen, after what was just done here */
  readonly recent = computed(() => this.recentOf(this.home()));

  /**
   * A cycle's days after what was just done here. In a filtered list, a copy shows only beside the
   * entry it is of, and one brought back only if it passes the filter.
   */
  shownDays(server: Day[], filter: ((e: Entry) => boolean) | null): Day[] {
    const held = filter ? new Set(server.flatMap((d) => d.entries.map((e) => e.id))) : null;
    const extra = this.extrasOf(this.home()).filter((x) => !held || (x.of ? held.has(x.of) : filter!(x.entry)));
    return daysWith(server, extra.map((x) => x.entry), this.hidden());
  }

  /** Lets the rows slide if the list about to show is not the one on screen */
  glide(now: Entry[], next: Entry[]): void {
    const keys = (list: Entry[]) => list.map((e) => this.keyOf(e.id)).join();
    if (keys(now) !== keys(next)) this.beforeShift.forEach((run) => run());
  }

  private shift(change: () => void): void {
    this.beforeShift.forEach((run) => run());
    change();
  }

  private hide(id: string): void {
    this.hidden.update((ids) => new Set(ids).add(id));
  }

  private unhide(id: string): void {
    this.done.delete(id);
    this.hidden.update((ids) => new Set([...ids].filter((x) => x !== id)));
  }

  /** Any later change reloads the lists, and they are right without help */
  private dropSettled(): void {
    if (this.extras().some((x) => !this.isCopying(x.entry.id))) this.extras.update((list) => list.filter((x) => this.isCopying(x.entry.id)));
    if (this.done.size) {
      this.hidden.update((ids) => new Set([...ids].filter((id) => !this.done.has(id))));
      this.done.clear();
    }
  }

  /**
   * A soft delete with "undo" (R-ENT-09). The entry leaves the lists at once while the server
   * deletes it, and "undo" brings it back at once (D-47). If deleting fails it comes back too, and
   * the promise gives the reason.
   */
  async remove(entry: Entry): Promise<void> {
    const id = entry.id;
    const scope = this.statsScope();
    let undone = false;
    const comeBack = () => this.shift(() => {
      this.cameBack.add(this.keyOf(id));
      this.unhide(id);
      this.extras.update((list) => [...list.filter((x) => x.entry.id !== id), { entry, scope }]);
    });
    this.shift(() => this.hide(id));
    const request = this.api.deleteEntry(id);
    const undo = async () => {
      undone = true;
      comeBack();
      // Not deleted after all: it never left
      if (!(await request.then(() => true, () => false))) return;
      try {
        const restored = await this.api.restoreEntry(id);
        this.extras.update((list) => list.map((x) => (x.entry.id === id ? { ...x, entry: restored } : x)));
      } catch (e) {
        this.shift(() => this.hide(id));
        this.done.add(id);
        this.toasts.show((e as ApiError).message);
      }
      this.reload();
    };
    this.toasts.show(`حُذف «${entry.name || this.catOf(entry.categoryId).name}»`, { action: { label: 'تراجع', run: () => void undo() }, rise: DELETED_TOAST_MS });

    try {
      await request;
    } catch (e) {
      if (undone) return;
      comeBack();
      throw e;
    }
    if (undone) return;
    this.done.add(id);
    this.reload();
  }

  /**
   * A copy dated today, with "undo" (R-ENT-07). It is in the list at once, under the returned key,
   * while the server saves it (D-46); if that fails it leaves again, and `done` gives the reason.
   */
  duplicate(entry: Entry): { key: string; done: Promise<void> } {
    const key = COPY_KEY + ++this.copied;
    const now = new Date().toISOString();
    const copy: Entry = { ...entry, id: key, entryDate: this.home()?.today ?? entry.entryDate, createdAt: now, updatedAt: now, version: 0 };
    this.shift(() => this.extras.update((list) => [{ of: entry.id, entry: copy }, ...list]));
    return { key, done: this.saveCopy(entry, key) };
  }

  private async saveCopy(entry: Entry, key: string): Promise<void> {
    const started = performance.now();
    const request = this.api.duplicateEntry(entry.id);
    let saved: string | null = null;
    let undone = false;
    const leave = () => this.shift(() => {
      this.extras.update((list) => list.filter((x) => this.keyOf(x.entry.id) !== key));
      if (saved) this.hide(saved);
    });
    const undo = async () => {
      undone = true;
      leave();
      this.gratitude.close();
      const made = await request.catch(() => null);
      if (!made) return;
      this.hide(made.id);
      try {
        await this.api.purgeEntry(made.id);
        this.done.add(made.id);
      } catch (e) {
        this.unhide(made.id);
        this.toasts.show((e as ApiError).message);
      }
      this.reload();
    };
    this.toasts.show('نُسخ بتاريخ اليوم: ', { money: entry.amount, action: { label: 'تراجع', run: () => void undo() }, rise: COPIED_TOAST_MS });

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
    this.extras.update((list) => list.map((x) => (x.entry.id === key ? { ...x, entry: made } : x)));
    this.goTo(made);
    // The thanks card waits until the copy has landed and been seen
    this.gratitude.added(made.type === 'INCOME' ? 'أُضيف دخل' : 'أُضيف', made.amount,
      Math.max(300, COPY_SEEN_MS - (performance.now() - started)));
  }
}
