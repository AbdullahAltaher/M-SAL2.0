import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';

import { Api } from '../../core/api/api';
import { ApiError } from '../../core/api/api-error';
import { Day, Stats } from '../../core/api/models';
import { chartNum, chartX, smoothPath, sliceVar } from '../../core/util/chart';
import { dayHeading, parseDate } from '../../core/util/dates';
import { AED, formatMoney } from '../../core/util/money';
import { searchKey } from '../../core/util/text';
import { CountTo } from '../../shared/components/count-to';
import { Icon } from '../../shared/components/icon';
import { MoneyView } from '../../shared/components/money';
import { Toasts } from '../../shared/toast/toast';
import { EntrySheets } from '../expenses/entry-sheets';
import { ExpensesStore } from '../expenses/expenses-store';
import { daysLeftLabel } from '../expenses/pace-rings';

const R = 42;
const CIRC = 2 * Math.PI * R;

/**
 * D-39: one category's days for "usage by category": expenses only (income and days without an
 * expense dropped), newest day first.
 */
export function categoryDays(days: Day[]): Day[] {
  return days
    .map((d) => ({ ...d, entries: d.entries.filter((e) => e.type === 'EXPENSE') }))
    .filter((d) => d.entries.length > 0)
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** One description's total, and what it was for (D-60) */
export interface DetailGroup { name: string; total: string; parts: { name: string; total: string }[]; rest: string | null }

/**
 * D-60: the descriptions of a category that have details, biggest first, each with the total of
 * every detail, and what had none in `rest`. Spellings count as one, as in the suggestions.
 */
export function detailGroups(days: Day[]): DetailGroup[] {
  const groups = new Map<string, { name: string; total: number; parts: Map<string, { name: string; total: number }>; rest: number }>();
  for (const e of days.flatMap((d) => d.entries)) {
    const fils = Math.round(Number(e.amount) * 100);
    const key = searchKey(e.name);
    const g = groups.get(key) ?? { name: e.name, total: 0, parts: new Map(), rest: 0 };
    groups.set(key, g);
    g.total += fils;
    const detail = e.detail?.trim();
    if (!detail) {
      g.rest += fils;
      continue;
    }
    const part = g.parts.get(searchKey(detail)) ?? { name: detail, total: 0 };
    part.total += fils;
    g.parts.set(searchKey(detail), part);
  }
  const money = (fils: number) => (fils / 100).toFixed(2);
  return [...groups.values()].filter((g) => g.parts.size).sort((a, b) => b.total - a.total).map((g) => ({
    name: g.name, total: money(g.total), rest: g.rest ? money(g.rest) : null,
    parts: [...g.parts.values()].sort((a, b) => b.total - a.total).map((p) => ({ name: p.name, total: money(p.total) })),
  }));
}

/** "أول 25 يوم": the days compared of each cycle (D-55) */
export function firstDays(n: number): string {
  if (n <= 1) return 'أول يوم';
  if (n === 2) return 'أول يومين';
  return 'أول ' + n + (n <= 10 ? ' أيام' : ' يوم');
}

/** Where the previous cycle was, on a category's bar: the bar's whole width is the cycle's total */
export function wasAt(previous: string | null | undefined, total: string): number | null {
  const was = Number(previous ?? 0);
  return was > 0 && Number(total) > 0 ? Math.min(100, (was / Number(total)) * 100) : null;
}

/** The curve in two parts: the finished cycles, and the way to the one still running (D-55) */
export function splitLast(path: string, from: [number, number]): [string, string] {
  const at = path.lastIndexOf('C');
  return at < 0 ? ['', ''] : [path.slice(0, at).trim(), `M${from[0]} ${from[1]} ${path.slice(at)}`];
}

/**
 * S-22: statistics of the selected cycle (M-SAL's renderStatsView, R-STA-01 to R-STA-06).
 * The figures come from the server; the charts are hand-written SVG, as in M-SAL.
 */
@Component({
  selector: 'app-stats-view',
  imports: [MoneyView, Icon, CountTo],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './stats-view.html',
})
export class StatsView {
  protected readonly store = inject(ExpensesStore);
  protected readonly sheets = inject(EntrySheets);
  private readonly api = inject(Api);
  private readonly toasts = inject(Toasts);

  protected readonly unit = AED;
  protected readonly stats = signal<Stats | null>(null);
  protected readonly today = computed(() => this.store.home()?.today ?? '');
  protected readonly isCycle = computed(() => this.store.selectedKey() !== 'none');

  /** Donut slices (donutCard) */
  protected readonly slices = computed(() => {
    const s = this.stats();
    if (!s) return [];
    const total = Number(s.total) || 1;
    const gap = s.categories.length > 1 ? 1.4 : 0;
    let off = 0;
    return s.categories.map((c, i) => {
      const len = CIRC * (Number(c.total) / total);
      const dash = Math.max(0.5, len - gap);
      const slice = { color: sliceVar(i), dash: `${dash.toFixed(2)} ${(CIRC - dash).toFixed(2)}`, offset: (-off).toFixed(2) };
      off += len;
      return slice;
    });
  });

  /** Last 7 days bars (barsChart) */
  protected readonly bars = computed(() => {
    const days = this.stats()?.lastDays ?? [];
    const W = 300, base = 112, maxH = 78, n = days.length, bw = W / Math.max(1, n);
    const maxV = Math.max(1, ...days.map((d) => Number(d.total)));
    return days.map((d, i) => {
      const total = Number(d.total);
      const w = Math.min(28, bw * 0.62);
      const x = chartX(i, n, bw / 2, W - bw / 2) - w / 2;
      const ht = total > 0 ? Math.max(6, Math.round((maxH * total) / maxV)) : 0;
      return {
        x: x.toFixed(1), w: w.toFixed(1), cx: (x + w / 2).toFixed(1), ht, y: base - ht, trackY: base - maxH, maxH,
        valY: Math.max(14, base - ht - 7), labY: base + 22, val: total > 0 ? chartNum(total) : '',
        day: String(parseDate(d.date)?.d ?? ''), today: d.date === this.today(),
      };
    });
  });

  /** Last 6 cycles curve (trendChart) */
  protected readonly trend = computed(() => {
    const tr = this.stats()?.trend ?? [];
    const left = 28, right = 272, top = 38, base = 126;
    const mx = Math.max(1, ...tr.map((p) => Number(p.total)));
    const pts = tr.map((p, i) => [chartX(i, tr.length, left, right), base - Math.round(((base - top) * Number(p.total)) / mx)] as [number, number]);
    const line = pts.length > 1 ? smoothPath(pts, top, base) : '';
    const running = !!this.stats()?.running;
    const [done, soFar] = running && line ? splitLast(line, pts[pts.length - 2]) : [line, ''];
    const area = line ? `${line} L${pts[pts.length - 1][0]} ${base} L${pts[0][0]} ${base} Z` : '';
    return {
      base, line: done, soFar, area, running,
      points: tr.map((p, i) => {
        const pd = parseDate(p.start);
        return { x: pts[i][0], y: pts[i][1], last: i === tr.length - 1, val: chartNum(p.total),
          valY: Math.max(14, pts[i][1] - 12), lab: pd ? `${pd.d}/${pd.m}` : '' };
      }),
    };
  });

  /** What is compared with the previous cycle; nothing when there is none */
  protected readonly compared = computed(() => {
    const s = this.stats();
    if (!s?.hasPreviousCycle || s.comparedDays === undefined) return null;
    return s.comparedDays === null
      ? { changes: 'مقارنة بالدورة السابقة كاملة', usage: 'الدورة السابقة كاملة' }
      : { changes: firstDays(s.comparedDays) + ' من كل دورة', usage: 'الدورة السابقة في ' + firstDays(s.comparedDays) };
  });

  /** "الدورة الحالية إلى الآن، باقي 6 أيام", while the cycle runs */
  protected readonly soFar = computed(() => {
    if (!this.stats()?.running) return '';
    const at = this.store.home()?.selected;
    const left = at?.summary?.daysLeft;
    return 'الدورة الحالية إلى الآن' + (left == null ? '' : '، ' + daysLeftLabel(left, at?.cycle?.expectedNextSalaryDate ?? null, this.today()));
  });

  protected readonly sliceVar = sliceVar;
  protected readonly wasAt = wasAt;

  /** D-39: the category opened in "usage by category" (one at a time), and the days loaded per category */
  protected readonly openCat = signal<string | null>(null);
  protected readonly catDays = signal<Record<string, Day[]>>({});
  protected readonly openDetails = computed(() => detailGroups(this.catDays()[this.openCat() ?? ''] ?? []));
  /** The account and cycle the loaded days belong to */
  private scope = '';

  constructor() {
    effect(() => {
      this.store.changed();
      const accountId = this.store.accountId();
      const key = this.store.selectedKey();
      if (!accountId || !key) return;
      // What home fetched in the background shows at once (D-43); the fresh ones follow
      const ready = untracked(() => this.store.stats());
      if (ready?.scope === accountId + '|' + key) this.stats.set(ready.stats);
      void this.api.stats(accountId, key).then((s) => {
        this.stats.set(s);
        this.store.stats.set({ scope: accountId + '|' + key, stats: s });
      }).catch((e: ApiError) => this.toasts.show(e.message));
      // Another account or cycle closes the open category; a change in the same one reloads it
      const scope = accountId + '|' + key;
      if (scope !== this.scope) {
        this.scope = scope;
        this.openCat.set(null);
        this.catDays.set({});
        return;
      }
      // Keep the open list on screen until its new days arrive
      const open = untracked(() => this.openCat());
      const kept = open ? untracked(() => this.catDays()[open]) : undefined;
      this.catDays.set(open && kept ? { [open]: kept } : {});
      if (open) this.loadCategory(open);
    });
  }

  protected toggle(categoryId: string): void {
    if (this.openCat() === categoryId) {
      this.openCat.set(null);
      return;
    }
    this.openCat.set(categoryId);
    if (!this.catDays()[categoryId]) this.loadCategory(categoryId);
  }

  private loadCategory(categoryId: string): void {
    const accountId = this.store.accountId();
    const key = this.store.selectedKey();
    if (!accountId || !key) return;
    const scope = this.scope;
    void this.api.entries(accountId, key, undefined, categoryId)
      .then((list) => {
        if (scope === this.scope) this.catDays.update((m) => ({ ...m, [categoryId]: categoryDays(list.days) }));
      })
      .catch((e: ApiError) => this.toasts.show(e.message));
  }

  protected label(date: string): string {
    return dayHeading(date, this.today());
  }

  protected fmt(v: string | number): string {
    return formatMoney(v);
  }

  protected delta(v: string): string {
    return (Number(v) > 0 ? '+' : '') + formatMoney(v);
  }

  protected kind(k: string): string {
    return k === 'NEW' ? 'جديد' : k === 'UP' ? 'ارتفاع' : 'انخفاض';
  }
}
