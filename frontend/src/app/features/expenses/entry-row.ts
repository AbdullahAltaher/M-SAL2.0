import { ChangeDetectionStrategy, Component, ElementRef, Injector, computed, inject, input, signal, viewChild } from '@angular/core';

import { ApiError } from '../../core/api/api-error';
import { Entry } from '../../core/api/models';
import { sliceVar } from '../../core/util/chart';
import { dayLabel } from '../../core/util/dates';
import { Icon } from '../../shared/components/icon';
import { MoneyView } from '../../shared/components/money';
import { Toasts } from '../../shared/toast/toast';
import { EntrySheets } from './entry-sheets';
import { ExpensesStore } from './expenses-store';
import { peelCopy } from './row-motion';

/** How far a row is dragged before letting go deletes or copies it */
const ARM = 96;
/** A drag starts after this much, and the row follows from there, without jumping it */
const SLOP = 8;
/** A quick flick copies from here already: a copy is harmless, and has "undo" (D-46) */
const FLICK = 44;
const FLICK_SPEED = 0.5;
/** The row's way back (.x-front's transition in glass.css) */
const BACK_MS = 340;

/**
 * One entry as a clean row (DESIGN.md D-21): the category's emoji on its colour, the description
 * with the category under it, and the amount. A tap edits it. Dragged toward the left edge it is
 * deleted (with "تراجع"), toward the right edge it is copied to today: the app is right-to-left,
 * so delete sits at the trailing edge as on the iPhone. Screen readers and keyboards get the
 * same two actions as buttons.
 */
@Component({
  selector: 'li[app-entry-row]',
  imports: [Icon, MoneyView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'x-row',
    '[class.fresh]': 'store.fresh() === entry().id',
    '[attr.data-key]': 'store.keyOf(entry().id)',
    '[class.dragging]': 'dragging()',
    '[attr.data-swipe]': 'side()',
    '[class.armed]': 'armed()',
    '(pointerdown)': 'down($event)',
    '(pointermove)': 'move($event)',
    '(pointerup)': 'up()',
    '(pointercancel)': 'cancel()',
  },
  template: `
    <div class="x-act del" aria-hidden="true"><app-icon name="trash" [size]="20" /><span>حذف</span></div>
    <div class="x-act copy" aria-hidden="true"><app-icon name="copy" [size]="20" /><span>نسخ لليوم</span></div>
    <button #front class="x-front" type="button" [style.transform]="offset() ? 'translateX(' + offset() + 'px)' : null"
            [attr.aria-label]="'تعديل ' + name()" (click)="open()">
      <span class="x-tile" aria-hidden="true" [style.--c]="color()">{{ cat().emoji }}</span>
      <span class="x-main">
        <span class="x-name" dir="auto">{{ name() }}</span>
        <span class="x-sub" dir="rtl">{{ sub() }}</span>
      </span>
      <span class="x-amt" [class.inc]="income()">@if (income()) {+}<app-money [value]="entry().amount" /></span>
    </button>
    <span class="x-vh">
      <button type="button" (click)="copy()">{{ 'نسخ ' + name() + ' بتاريخ اليوم' }}</button>
      <button type="button" (click)="store.remove(entry())">{{ 'حذف ' + name() }}</button>
    </span>
  `,
})
export class EntryRow {
  protected readonly store = inject(ExpensesStore);
  protected readonly sheets = inject(EntrySheets);
  private readonly toasts = inject(Toasts);
  private readonly injector = inject(Injector);
  private readonly front = viewChild.required<ElementRef<HTMLElement>>('front');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly entry = input.required<Entry>();
  readonly showDate = input(false);
  readonly today = input('');

  protected readonly cat = computed(() => this.store.catOf(this.entry().categoryId));
  protected readonly name = computed(() => this.entry().name || this.cat().name);
  protected readonly income = computed(() => this.entry().type === 'INCOME');
  /** Under the description: the category, and the day when the list is not by day */
  protected readonly sub = computed(() => {
    const parts = [this.income() ? 'دخل' : this.cat().name];
    if (this.showDate()) parts.push(dayLabel(this.entry().entryDate, this.today()));
    return parts.join(' · ');
  });
  /** Each category keeps one colour, in the order of the categories list */
  protected readonly color = computed(() => {
    const i = this.store.categories().findIndex((c) => c.id === this.entry().categoryId);
    return sliceVar(Math.max(0, i));
  });

  protected readonly offset = signal(0);
  protected readonly dragging = signal(false);
  /** What is under the row stays until it is back in its place */
  private readonly held = signal<'del' | 'copy' | null>(null);
  protected readonly side = computed(() => (this.offset() > 0 ? 'del' : this.offset() < 0 ? 'copy' : this.held()));
  protected readonly armed = computed(() => Math.abs(this.offset()) >= ARM);

  private start: { x: number; y: number; id: number } | null = null;
  private axis: 'x' | 'y' | null = null;
  private swiped = false;
  private backTimer: ReturnType<typeof setTimeout> | null = null;
  /** The finger's last places, for its speed at the end */
  private trail: { x: number; t: number }[] = [];

  protected open(): void {
    if (this.swiped || this.store.isCopying(this.entry().id)) return;
    void this.sheets.edit(this.entry());
  }

  protected down(e: PointerEvent): void {
    if ((e.pointerType === 'mouse' && e.button !== 0) || this.store.isCopying(this.entry().id)) return;
    this.start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    this.axis = null;
    this.swiped = false;
    this.trail = [];
  }

  protected move(e: PointerEvent): void {
    if (!this.start || e.pointerId !== this.start.id) return;
    const dx = e.clientX - this.start.x;
    const dy = e.clientY - this.start.y;
    if (!this.axis) {
      if (Math.abs(dx) > SLOP && Math.abs(dx) > Math.abs(dy)) {
        this.axis = 'x';
        this.letGoOfBack();
        this.dragging.set(true);
        this.host.setPointerCapture(e.pointerId);
      } else if (Math.abs(dy) > SLOP) {
        this.axis = 'y';
        this.start = null;
        return;
      }
    }
    if (this.axis !== 'x') return;
    // past the arming point it follows the finger more slowly
    const way = Math.max(0, Math.abs(dx) - SLOP);
    this.offset.set(Math.sign(dx) * (way > ARM ? ARM + (way - ARM) * 0.35 : way));
    const t = performance.now();
    this.trail = [...this.trail.filter((p) => t - p.t < 80), { x: e.clientX, t }];
  }

  protected up(): void {
    if (this.axis !== 'x') {
      this.start = null;
      return;
    }
    this.swiped = true;
    const side = this.side();
    const armed = this.armed();
    const flicked = side === 'copy' && Math.abs(this.offset()) >= FLICK && this.speed() <= -FLICK_SPEED;
    this.dragging.set(false);
    this.start = null;
    this.axis = null;
    if (armed && side === 'del') {
      this.offset.set(this.host.offsetWidth);
      setTimeout(() => {
        // the row folds away, so the rows under it rise instead of jumping when the list reloads (D-45)
        const fold = this.fold();
        this.store.remove(this.entry()).catch((err: ApiError) => {
          fold?.cancel();
          this.offset.set(0);
          this.toasts.show(err.message);
        });
      }, 180);
    } else {
      if (side === 'copy' && (armed || flicked)) this.copy();
      this.goBack(side);
    }
    // the click that follows a drag is not a tap
    setTimeout(() => (this.swiped = false), 50);
  }

  /** A copy peels off where the finger left the row and flies to today, without waiting (D-46) */
  protected copy(): void {
    const fly = peelCopy(this.front().nativeElement, this.injector);
    const { key, done } = this.store.duplicate(this.entry());
    fly(key);
    done.catch((err: ApiError) => this.toasts.show(err.message));
  }

  /** Pixels a millisecond over the drag's last moment, negative toward the left; 0 after a pause */
  private speed(): number {
    const now = performance.now();
    const from = this.trail.find((p) => now - p.t < 80);
    const to = this.trail.at(-1);
    return from && to && to.t > from.t ? (to.x - from.x) / (to.t - from.t) : 0;
  }

  private goBack(side: 'del' | 'copy' | null): void {
    this.letGoOfBack();
    this.held.set(side);
    this.offset.set(0);
    this.backTimer = setTimeout(() => this.held.set(null), BACK_MS);
  }

  private letGoOfBack(): void {
    if (this.backTimer) clearTimeout(this.backTimer);
    this.held.set(null);
  }

  /**
   * Height to nothing, with the list's gap, kept folded until the list reloads without it. The
   * last row of a day takes its day (the heading too) with it, so nothing jumps after either.
   */
  private fold(): { cancel(): void } | null {
    if (typeof this.host.animate !== 'function') return null;
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    const list = this.host.parentElement;
    const day = list && list.children.length === 1 ? list.closest<HTMLElement>('.x-day') : null;
    const target = day ?? this.host;
    const gap = target.parentElement ? parseFloat(getComputedStyle(target.parentElement).rowGap) || 0 : 0;
    const overflow = target.style.overflow;
    target.style.overflow = 'hidden';
    const animation = target.animate(
      [{ height: target.offsetHeight + 'px', marginBottom: '0px', opacity: 1 }, { height: '0px', marginBottom: -gap + 'px', opacity: 0 }],
      { duration: 280, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' },
    );
    return {
      cancel: () => {
        animation.cancel();
        target.style.overflow = overflow;
      },
    };
  }

  protected cancel(): void {
    this.start = null;
    this.axis = null;
    this.dragging.set(false);
    this.goBack(this.side());
  }
}
