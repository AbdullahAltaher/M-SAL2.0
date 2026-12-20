import { DOCUMENT, NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, HostListener, Injector, afterNextRender, effect, inject, signal, untracked, viewChild } from '@angular/core';

import { dropKeyboard, isTextField } from '../../core/pwa/keyboard';
import { SHEET_CLOSE_MS, Sheets } from './sheets';

/** As in ledger.css, ".sheet" */
const OPEN_MS = 500;
const SWAP_MS = 420;
const SWAP_EASE = 'cubic-bezier(.45,.05,.15,1)';

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Draws the open sheet with M-SAL's markup and classes (sheet-back, sheet, sheet-grab...), so
 * the copied CSS animates it the same way: slide up, drag the grabber down to close (past 30%
 * of its height or a fast flick), tap outside or press Escape to close (enableSheetDrag).
 */
@Component({
  selector: 'app-sheet-host',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (sheets.current(); as s) {
      <div class="sheet-back" [class.on]="on()" [class.settled]="settled()" [class.closing]="sheets.closing()"
           [class.drag]="dragging()" [class.flung]="flung()" (click)="backdrop($event)" #back>
        <div class="sheet" role="dialog" aria-modal="true" [attr.aria-label]="s.title()" tabindex="-1" #sheet>
          <div class="sheet-grab" aria-hidden="true" (pointerdown)="dragStart($event)" (pointermove)="dragMove($event)"
               (pointerup)="dragEnd($event, false)" (pointercancel)="dragEnd($event, true)"></div>
          <div class="sheet-head">
            <h2 class="sheet-title" dir="rtl">{{ s.title() }}</h2>
            <button class="icon-btn sheet-x" type="button" aria-label="إغلاق" (click)="sheets.close()">
              <span class="sx-glyph" aria-hidden="true">×</span><span class="sx-text">إلغاء</span>
            </button>
          </div>
          <div class="sheet-body">
            <ng-container *ngComponentOutlet="s.component; inputs: s.inputs" />
          </div>
        </div>
      </div>
    }
  `,
})
export class SheetHost {
  protected readonly sheets = inject(Sheets);
  private readonly document = inject(DOCUMENT);

  protected readonly on = signal(false);
  protected readonly settled = signal(false);
  protected readonly dragging = signal(false);
  protected readonly flung = signal(false);
  private readonly injector = inject(Injector);

  private readonly back = viewChild<ElementRef<HTMLElement>>('back');
  private readonly sheet = viewChild<ElementRef<HTMLElement>>('sheet');

  private opener: Element | null = null;
  private y0: number | null = null;
  private last = 0;
  private lastT = 0;
  private velocity = 0;

  constructor() {
    // Open: paint below the screen first, then slide in
    effect(() => {
      const s = this.sheets.current();
      if (!s || this.sheets.closing()) return;
      if (untracked(this.on)) {
        this.swap();
        return;
      }
      this.flung.set(false);
      this.opener = this.document.activeElement;
      this.on.set(false);
      this.settled.set(false);
      this.document.documentElement.classList.add('noscroll');
      requestAnimationFrame(() => requestAnimationFrame(() => {
        this.on.set(true);
        this.sheet()?.nativeElement.focus({ preventScroll: true });
      }));
      setTimeout(() => this.settled.set(true), reducedMotion() ? 160 : OPEN_MS + 30);
    });
    // Close: slide down, then remove
    effect(() => {
      if (!this.sheets.closing()) return;
      const closing = this.sheets.current();
      this.on.set(false);
      // The keyboard goes down with the sheet, before its field is removed (D-54)
      untracked(() => dropKeyboard(this.document));
      setTimeout(() => {
        // Another sheet may have opened meanwhile (such as "new category" from "categories")
        if (this.sheets.current() !== closing || !this.sheets.closing()) return;
        this.sheets.finishClose();
        this.document.documentElement.classList.remove('noscroll');
        // not a field: that would call the keyboard back
        if (this.opener instanceof HTMLElement && !isTextField(this.opener) && this.document.contains(this.opener)) {
          this.opener.focus({ preventScroll: true });
        }
      }, reducedMotion() ? 140 : SHEET_CLOSE_MS);
    });
  }

  /**
   * A sheet opened from another one (such as "الفئات" from "المزيد") takes its place: the panel
   * stays, goes to the new height, and the old content fades into the new, instead of changing in one frame.
   */
  private swap(): void {
    const sheet = this.sheet()?.nativeElement;
    const canMove = !!sheet && typeof sheet.animate === 'function';
    const from = sheet?.offsetHeight ?? 0;
    const old = !canMove || reducedMotion() ? null : this.picture(sheet);
    // after the picture, which shows the sheet as it was
    untracked(() => dropKeyboard(this.document));
    if (!canMove) return;
    afterNextRender(() => {
      sheet.scrollTop = 0;
      sheet.focus({ preventScroll: true });
      if (!old) return;
      sheet.appendChild(old);
      old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' })
        .finished.catch(() => undefined).finally(() => old.remove());
      const to = sheet.offsetHeight;
      if (Math.abs(to - from) > 1) {
        this.follow(sheet, sheet.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: SWAP_MS, easing: SWAP_EASE }));
      }
      for (const part of sheet.querySelectorAll('.sheet-title, .sheet-body')) {
        part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: SWAP_MS - 60, delay: 60, fill: 'backwards', easing: 'cubic-bezier(.4,0,.2,1)' });
      }
    }, { injector: this.injector });
  }

  /**
   * Content that arrives from the server while the panel goes to the new sheet's height (D-57): the
   * panel goes on from where it is to the new height, or waits there for content that is still
   * growing, instead of shrinking first and jumping open after.
   */
  private follow(sheet: HTMLElement, going: Animation): void {
    const body = sheet.querySelector('.sheet-body');
    if (!body || typeof ResizeObserver !== 'function') return;
    let was = body.clientHeight;
    const watch = new ResizeObserver(() => {
      if (Math.abs(body.clientHeight - was) < 1) return;
      was = body.clientHeight;
      watch.disconnect();
      const now = sheet.offsetHeight;
      going.cancel();
      const full = sheet.offsetHeight;
      if (full >= now) {
        this.follow(sheet, sheet.animate([{ height: now + 'px' }, { height: full + 'px' }], { duration: SWAP_MS, easing: SWAP_EASE }));
        return;
      }
      sheet.animate([{ minHeight: now + 'px' }, { minHeight: now + 'px' }], { duration: SWAP_MS + 40 }).finished.then(() => {
        const end = sheet.offsetHeight;
        if (now - end > 1) sheet.animate([{ height: now + 'px' }, { height: end + 'px' }], { duration: SWAP_MS, easing: SWAP_EASE });
      }, () => undefined);
    });
    watch.observe(body);
    going.finished.catch(() => undefined).finally(() => watch.disconnect());
  }

  /** What the sheet shows now, as a still picture over the same place */
  private picture(sheet: HTMLElement): HTMLElement {
    const layer = this.document.createElement('div');
    layer.setAttribute('aria-hidden', 'true');
    layer.inert = true;
    layer.style.cssText = `position:absolute;inset:0 0 auto;height:${sheet.clientHeight}px;overflow:hidden;pointer-events:none`;
    for (const part of sheet.querySelectorAll<HTMLElement>('.sheet-title, .sheet-body')) {
      const copy = part.cloneNode(true) as HTMLElement;
      const at = part.getBoundingClientRect();
      const box = sheet.getBoundingClientRect();
      copy.style.cssText = `position:absolute;margin:0;left:${at.left - box.left}px;top:${at.top - box.top}px;width:${at.width}px;height:${at.height}px`;
      layer.appendChild(copy);
    }
    return layer;
  }

  protected backdrop(event: MouseEvent): void {
    if (event.target === this.back()?.nativeElement) this.sheets.close();
  }

  @HostListener('document:keydown.escape')
  protected escape(): void {
    if (this.sheets.current()) this.sheets.close();
  }

  protected dragStart(event: PointerEvent): void {
    if (!this.settled()) return;
    this.y0 = event.clientY;
    this.last = event.clientY;
    this.lastT = performance.now();
    this.velocity = 0;
    (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
    this.dragging.set(true);
  }

  protected dragMove(event: PointerEvent): void {
    if (this.y0 === null) return;
    const dy = Math.max(0, event.clientY - this.y0);
    const now = performance.now();
    if (now > this.lastT) {
      this.velocity = (event.clientY - this.last) / (now - this.lastT);
      this.last = event.clientY;
      this.lastT = now;
    }
    const sheet = this.sheet()?.nativeElement;
    if (sheet) {
      sheet.style.transform = `translateY(${dy}px)`;
      this.back()?.nativeElement.style.setProperty('--dim', String(Math.max(0, 1 - dy / (sheet.offsetHeight || 1))));
    }
  }

  protected dragEnd(event: PointerEvent, cancelled: boolean): void {
    if (this.y0 === null) return;
    const dy = cancelled ? 0 : Math.max(0, event.clientY - this.y0);
    this.y0 = null;
    this.dragging.set(false);
    const sheet = this.sheet()?.nativeElement;
    const height = sheet?.offsetHeight || 1;
    if (sheet) {
      void sheet.offsetHeight;
      sheet.style.transform = '';
    }
    if (!cancelled && (dy > height * 0.3 || (this.velocity > 0.6 && dy > 8))) {
      this.flung.set(true);
      this.sheets.close();
    } else this.back()?.nativeElement.style.removeProperty('--dim');
  }
}
