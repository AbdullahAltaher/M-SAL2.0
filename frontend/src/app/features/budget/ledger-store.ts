import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject, signal } from '@angular/core';

import { Api } from '../../core/api/api';
import { ApiError } from '../../core/api/api-error';
import { Budget, BudgetGroup, BudgetItem } from '../../core/api/models';
import { BudgetsStore } from '../../core/data/budgets-store';
import { parseLedgerAmount } from '../../core/util/amounts';
import { computeTotals } from '../../core/util/budget-totals';

/** An amount field as M-SAL shows it: "~1,234.5", or "" when empty (displayRaw). */
const NF = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
export function displayRaw(raw: string): string {
  const p = parseLedgerAmount(raw);
  return p.amount === null ? '' : (p.isApprox ? '~' : '') + NF.format(Number(p.amount));
}
/** The canonical text kept in the state ("~1234.5"); displayRaw formats it for showing. */
function fromServer(amount: string | null, approx: boolean): string {
  return amount === null ? '' : (approx ? '~' : '') + String(Number(amount));
}

/** The sum of the items not marked as paid, and whether any of them is approximate (R-BUD-07) */
export function unpaidOf(items: LedgerItem[]): { count: number; amount: number; isApprox: boolean } {
  const left = items.filter((i) => !i.isDone).map((i) => parseLedgerAmount(i.raw));
  return {
    count: left.length,
    amount: left.reduce((n, a) => n + Math.round((Number(a.amount) || 0) * 100), 0) / 100,
    isApprox: left.some((a) => a.isApprox),
  };
}

export interface LedgerItem {
  id: string;
  name: string;
  /** What the field holds, such as "~400" */
  raw: string;
  isDone: boolean;
}

export interface LedgerGroup {
  id: string;
  title: string;
  items: LedgerItem[];
}

export interface LedgerState {
  id: string;
  name: string;
  monthLabel: string;
  salaryLabel: string;
  salaryRaw: string;
  groups: LedgerGroup[];
}

type Kind = 'budget' | 'group' | 'item';

/** How long a deleted item can come back: as long as the message with "تراجع", and a breath */
const UNDO_MS = 7400;

/**
 * The open budget's ledger (S-10) and its auto-save (API.md section 5): every field saves
 * 600ms after typing stops, or at once on leaving it; one request at a time per record, sent
 * with the latest version, so the user never conflicts with themselves. Totals are computed
 * here while typing (R-BUD-01); the server's are the reference after saving.
 */
@Injectable({ providedIn: 'root' })
export class LedgerStore {
  private readonly api = inject(Api);
  private readonly budgets = inject(BudgetsStore);

  readonly state = signal<LedgerState | null>(null);
  /** Set when a save failed ("لم يُحفظ"), cleared by the next success */
  readonly failed = signal(false);

  readonly totals = computed(() => {
    const s = this.state();
    if (!s) return null;
    return computeTotals(parseLedgerAmount(s.salaryRaw),
      s.groups.map((g) => g.items.map((i) => parseLedgerAmount(i.raw))));
  });

  private readonly versions = new Map<string, number>();
  private readonly pending = new Map<string, { kind: Kind; changes: Record<string, unknown>; timer: ReturnType<typeof setTimeout> | null }>();
  private readonly inflight = new Map<string, Promise<void>>();
  /** The server's id of an item made here: the item keeps its first id on screen, so its row and the typing stay */
  private readonly made = new Map<string, string>();
  /** Items deleted on screen that the server still has, until "تراجع" is gone (D-59) */
  private readonly held = new Map<string, { groupId: string; index: number; item: LedgerItem; timer: ReturnType<typeof setTimeout> }>();
  /** The item that "تراجع" just brought back: it comes in the way it went */
  readonly cameBack = signal<string | null>(null);
  /** What the items not marked as paid add up to (R-BUD-07) */
  readonly unpaid = computed(() => unpaidOf(this.state()?.groups.flatMap((g) => g.items) ?? []));

  constructor() {
    const document = inject(DOCUMENT);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.commitAll();
    });
  }

  async load(): Promise<void> {
    const id = this.budgets.currentId();
    if (!id) return;
    await this.flushAll();
    this.apply(await this.api.budget(id));
  }

  // ── Editing (local first, then saved) ───────────────────────

  editBudget(field: 'monthLabel' | 'salaryLabel', value: string, now = false): void {
    this.patchState((s) => ({ ...s, [field]: value }));
    this.schedule('budget', this.state()!.id, { [field]: value }, now);
  }

  editSalary(raw: string, now = false): void {
    this.patchState((s) => ({ ...s, salaryRaw: raw }));
    const p = parseLedgerAmount(raw);
    this.schedule('budget', this.state()!.id, { salary: p.amount === null ? null : { amount: p.amount, isApprox: p.isApprox } }, now);
  }

  editTitle(groupId: string, title: string, now = false): void {
    this.patchGroup(groupId, (g) => ({ ...g, title }));
    this.schedule('group', groupId, { title }, now);
  }

  editName(itemId: string, name: string, now = false): void {
    this.patchItem(itemId, (i) => ({ ...i, name }));
    this.schedule('item', itemId, { name }, now);
  }

  editAmount(itemId: string, raw: string, now = false): void {
    this.patchItem(itemId, (i) => ({ ...i, raw }));
    const p = parseLedgerAmount(raw);
    this.schedule('item', itemId, { amount: p.amount, isApprox: p.isApprox }, now);
  }

  /** "تم الصرف" saves at once and never changes a total (R-BUD-01). */
  toggleDone(itemId: string): void {
    let done = false;
    this.patchItem(itemId, (i) => ((done = !i.isDone), { ...i, isDone: done }));
    this.schedule('item', itemId, { isDone: done }, true);
  }

  // ── Structure ───────────────────────────────────────────────

  async addGroup(): Promise<string | null> {
    const s = this.state();
    if (!s) return null;
    const group = await this.api.addGroup(s.id);
    this.versions.set(group.id, group.version);
    group.items.forEach((i) => this.versions.set(i.id, i.version));
    this.patchState((st) => ({ ...st, groups: [...st.groups, this.toGroup(group)] }));
    return group.id;
  }

  /**
   * The empty item shows at the tap, and the server makes it meanwhile (D-58): the keyboard of the
   * iPhone opens only inside the tap. What is typed before the answer waits for it, then is saved.
   * If the server cannot make it, it goes again, and {@code saved} fails with the reason.
   */
  addItem(groupId: string): { id: string; saved: Promise<void> } {
    const id = 'new-' + crypto.randomUUID();
    this.patchGroup(groupId, (g) => ({ ...g, items: [...g.items, { id, name: '', raw: '', isDone: false }] }));
    const saved = this.api.addItem(groupId).then((item) => {
      this.made.set(id, item.id);
      this.versions.set(id, item.version);
    });
    const settled = saved.catch(() => {
      this.cancel(id);
      this.dropItem(id);
    }).finally(() => {
      if (this.inflight.get(id) === settled) this.inflight.delete(id);
    });
    this.inflight.set(id, settled);
    return { id, saved };
  }

  /**
   * The item goes from the screen and the totals at once, and from the server only when "تراجع" is
   * gone (D-59): so it can come back as it was, in its place. Returns what brings it back, or null
   * for an empty item, which goes for good.
   */
  deleteItem(itemId: string): (() => void) | null {
    const group = this.state()?.groups.find((g) => g.items.some((i) => i.id === itemId));
    if (!group) return null;
    const index = group.items.findIndex((i) => i.id === itemId);
    const item = group.items[index];
    const empty = !item.name.trim() && !item.raw.trim();
    if (empty) this.cancel(itemId);
    // what was just typed is saved, for an item that comes back
    else void this.flush(itemId);
    this.dropItem(itemId);
    this.held.set(itemId, { groupId: group.id, index, item, timer: setTimeout(() => void this.commit(itemId), empty ? 0 : UNDO_MS) });
    return empty ? null : () => this.restore(group.id, index, item);
  }

  private restore(groupId: string, index: number, item: LedgerItem): void {
    const held = this.held.get(item.id);
    if (held) {
      clearTimeout(held.timer);
      this.held.delete(item.id);
      this.cameBack.set(item.id);
      // only for this motion, not when its group is folded and opened later
      setTimeout(() => this.cameBack.set(null), 1200);
      this.patchGroup(groupId, (g) => ({ ...g, items: [...g.items.slice(0, index), item, ...g.items.slice(index)] }));
      return;
    }
    // the server has deleted it meanwhile (the app was left, or another person opened): a new one like it
    if (!this.state()?.groups.some((g) => g.id === groupId)) return;
    const { id, saved } = this.addItem(groupId);
    saved.catch(() => undefined);
    this.editName(id, item.name);
    this.editAmount(id, item.raw, !item.isDone);
    if (item.isDone) this.toggleDone(id);
  }

  /** The server deletes it. If it cannot, the item comes back, and "لم يُحفظ" shows. */
  private async commit(itemId: string): Promise<void> {
    const held = this.held.get(itemId);
    if (!held) return;
    clearTimeout(held.timer);
    this.held.delete(itemId);
    // one still being made, or saved, is deleted after that
    await this.inflight.get(itemId);
    const id = this.serverId(itemId);
    if (!id) return;
    try {
      await this.api.deleteItem(id);
      this.budgets.markSaved();
    } catch {
      this.failed.set(true);
      this.patchGroup(held.groupId, (g) => ({ ...g, items: [...g.items.slice(0, held.index), held.item, ...g.items.slice(held.index)] }));
    }
  }

  private async commitAll(): Promise<void> {
    await Promise.allSettled([...this.held.keys()].map((id) => this.commit(id)));
  }

  async deleteGroup(groupId: string): Promise<void> {
    const group = this.state()?.groups.find((g) => g.id === groupId);
    group?.items.forEach((i) => this.cancel(i.id));
    for (const [id, h] of this.held) {
      if (h.groupId !== groupId) continue;
      clearTimeout(h.timer);
      this.held.delete(id);
    }
    this.cancel(groupId);
    this.patchState((s) => ({ ...s, groups: s.groups.filter((g) => g.id !== groupId) }));
    await this.api.deleteGroup(groupId);
    this.budgets.markSaved();
  }

  /** R-BUD-05: clears "done" and sets this month's name. */
  async newMonth(): Promise<void> {
    const s = this.state();
    if (!s) return;
    await this.flushAll();
    const budget = await this.api.newMonth(s.id);
    this.apply(budget);
    this.budgets.patched(budget.id, { monthLabel: budget.monthLabel, version: budget.version });
    this.budgets.markSaved();
  }

  /** Waits for every pending save (before switching budget or leaving). */
  async flushAll(): Promise<void> {
    await Promise.allSettled([...[...this.pending.keys()].map((id) => this.flush(id)), ...this.inflight.values(), this.commitAll()]);
  }

  // ── Saving ──────────────────────────────────────────────────

  private schedule(kind: Kind, id: string, changes: Record<string, unknown>, now: boolean): void {
    const p = this.pending.get(id);
    if (p?.timer) clearTimeout(p.timer);
    const merged = { kind, changes: { ...(p?.changes ?? {}), ...changes }, timer: null as ReturnType<typeof setTimeout> | null };
    this.pending.set(id, merged);
    if (now) void this.flush(id);
    else merged.timer = setTimeout(() => void this.flush(id), 600);
  }

  private async flush(id: string): Promise<void> {
    // One request at a time per record: wait for the one in flight, then send the latest
    const before = this.inflight.get(id);
    if (before) await before;
    const p = this.pending.get(id);
    if (!p) return;
    if (p.timer) clearTimeout(p.timer);
    this.pending.delete(id);
    const run = this.send(p.kind, id, p.changes).finally(() => {
      if (this.inflight.get(id) === run) this.inflight.delete(id);
    });
    this.inflight.set(id, run);
    await run;
  }

  private async send(kind: Kind, id: string, changes: Record<string, unknown>): Promise<void> {
    const body = { ...changes, version: this.versions.get(id) ?? 0 };
    try {
      if (kind === 'budget') {
        const saved = await this.api.patchBudget(id, body);
        this.versions.set(id, saved.version);
        this.budgets.patched(id, { name: saved.name, monthLabel: saved.monthLabel, version: saved.version });
      } else if (kind === 'group') {
        this.versions.set(id, (await this.api.patchGroup(id, body as { title?: string; version: number })).version);
      } else {
        this.versions.set(id, (await this.api.patchItem(this.serverId(id) ?? id, body)).version);
      }
      this.failed.set(false);
      this.budgets.markSaved();
    } catch (e) {
      this.failed.set(true);
      // Changed on another device: reload so the user sees the latest (SYS-E005)
      if ((e as ApiError).code === 'SYS-E005') await this.load();
    }
  }

  private cancel(id: string): void {
    const p = this.pending.get(id);
    if (p?.timer) clearTimeout(p.timer);
    this.pending.delete(id);
  }

  // ── State helpers ───────────────────────────────────────────

  private apply(budget: Budget): void {
    this.versions.set(budget.id, budget.version);
    budget.groups.forEach((g) => {
      this.versions.set(g.id, g.version);
      g.items.forEach((i) => this.versions.set(i.id, i.version));
    });
    this.state.set({
      id: budget.id, name: budget.name, monthLabel: budget.monthLabel, salaryLabel: budget.salaryLabel,
      salaryRaw: fromServer(budget.salary.amount, budget.salary.isApprox), groups: budget.groups.map((g) => this.toGroup(g)),
    });
  }

  private toGroup(g: BudgetGroup): LedgerGroup {
    return { id: g.id, title: g.title, items: g.items.map((i) => this.toItem(i)) };
  }

  private toItem(i: BudgetItem): LedgerItem {
    return { id: i.id, name: i.name, raw: fromServer(i.amount, i.isApprox), isDone: i.isDone };
  }

  private patchState(fn: (s: LedgerState) => LedgerState): void {
    const s = this.state();
    if (s) this.state.set(fn(s));
  }

  private patchGroup(groupId: string, fn: (g: LedgerGroup) => LedgerGroup): void {
    this.patchState((s) => ({ ...s, groups: s.groups.map((g) => (g.id === groupId ? fn(g) : g)) }));
  }

  private dropItem(itemId: string): void {
    this.patchState((s) => ({ ...s, groups: s.groups.map((g) => ({ ...g, items: g.items.filter((i) => i.id !== itemId) })) }));
  }

  /** The id the server knows; none for an item it never made */
  private serverId(itemId: string): string | null {
    return this.made.get(itemId) ?? (itemId.startsWith('new-') ? null : itemId);
  }

  private patchItem(itemId: string, fn: (i: LedgerItem) => LedgerItem): void {
    this.patchState((s) => ({ ...s, groups: s.groups.map((g) => ({ ...g, items: g.items.map((i) => (i.id === itemId ? fn(i) : i)) })) }));
  }
}
