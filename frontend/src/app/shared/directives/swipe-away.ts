import { DestroyRef, Directive, ElementRef, inject, output } from '@angular/core';

/** As an entry's row (entry-row.ts): how far it is dragged before letting go deletes it */
const ARM = 96;
/** A drag starts after this much, and the row follows from there, without jumping it */
const SLOP = 8;

/**
 * A row that is deleted by dragging it to the right, like an entry (D-21, D-59). It writes only
 * "--sx" on the row, and the classes "dragging" and "armed": the styles move the row's front and
 * the red that comes in behind it. A field being typed in is left to its own gestures.
 */
@Directive({
  selector: '[appSwipeAway]',
  host: {
    '(pointerdown)': 'down($event)',
    '(pointermove)': 'move($event)',
    '(pointerup)': 'up()',
    '(pointercancel)': 'back()',
  },
})
export class SwipeAway {
  /** Let go far enough: the row is to be deleted, from the place it was dragged to */
  readonly appSwipeAway = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private start: { x: number; y: number; id: number } | null = null;
  private sideways = false;
  private way = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.start = null));
  }

  protected down(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const at = e.target as Element | null;
    if (at instanceof HTMLInputElement && at === document.activeElement) return;
    this.start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    this.sideways = false;
  }

  protected move(e: PointerEvent): void {
    if (!this.start || e.pointerId !== this.start.id) return;
    const dx = e.clientX - this.start.x;
    const dy = e.clientY - this.start.y;
    if (!this.sideways) {
      if (dx > SLOP && dx > Math.abs(dy)) {
        this.sideways = true;
        this.host.classList.add('dragging');
        this.host.setPointerCapture?.(e.pointerId);
      } else if (Math.abs(dy) > SLOP || dx < -SLOP) {
        this.start = null;
        return;
      } else return;
    }
    const far = Math.max(0, dx - SLOP);
    // past the arming point it follows the finger more slowly
    this.way = far > ARM ? ARM + (far - ARM) * 0.35 : far;
    this.host.style.setProperty('--sx', this.way + 'px');
    this.host.classList.toggle('armed', this.way >= ARM);
  }

  protected up(): void {
    if (!this.sideways) {
      this.start = null;
      return;
    }
    if (this.way < ARM) {
      this.back();
      return;
    }
    this.start = null;
    this.sideways = false;
    this.appSwipeAway.emit();
  }

  /** Not far enough, or the browser took the gesture: the row goes back to its place */
  protected back(): void {
    this.start = null;
    this.sideways = false;
    this.way = 0;
    this.host.classList.remove('dragging', 'armed');
    this.host.style.removeProperty('--sx');
  }
}
