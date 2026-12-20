import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs';

/** Closing the keyboard takes the iPhone about a third of a second; its sizes are right only after it */
const SETTLE_MS = 700;
/** A difference smaller than any keyboard is something else (Safari's own bars), and is left alone */
const KEYBOARD_MIN = 120;

const NOT_TEXT = ['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'];

/** A field one types in */
export function isTextField(el: Element | null): boolean {
  if (el instanceof HTMLInputElement) return !NOT_TEXT.includes(el.type);
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable === true);
}

/**
 * Lets go of the field being typed in, so the iPhone closes its keyboard. Called before a field
 * leaves the page: removing it while the keyboard is open can leave the iPhone counting a
 * keyboard that is no longer there (DESIGN.md D-54).
 */
export function dropKeyboard(doc: Document = document): void {
  const at = doc.activeElement;
  if (isTextField(at)) (at as HTMLElement).blur();
}

export interface Viewports {
  /** The page's own height, that position:fixed is placed in */
  layout: number;
  /** What the browser says is visible, and how far down the page's window it starts */
  visible: number;
  offsetTop: number;
  scale: number;
}

/**
 * How far the fixed parts have moved up with the page, in px: 0 unless the browser still leaves
 * out a keyboard's height (call it only when no keyboard is open). It then scrolls the visible
 * part inside the page's window, by up to that height, and fixed parts go along with the page.
 */
export function stuckGap(v: Viewports): number {
  const missing = v.layout - v.visible;
  if (Math.abs(v.scale - 1) > 0.01 || missing < KEYBOARD_MIN) return 0;
  return Math.round(Math.min(Math.max(v.offsetTop, 0), missing));
}

/**
 * The iPhone's keyboard and the fixed parts of the app (D-54). Two things: the keyboard closes
 * before a page with a field goes; and if the iPhone still counts a keyboard after it has closed
 * (a bug of iOS: the bottom bar went up with the page and stood in the middle of the screen), the
 * fixed parts are moved back by the same distance: "vv-stuck" and --vv-gap, in glass.css.
 */
@Injectable({ providedIn: 'root' })
export class Keyboard {
  private readonly document = inject(DOCUMENT);
  private gap = 0;
  private settling: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    const sub = inject(Router).events.pipe(filter((e) => e instanceof NavigationStart))
      .subscribe(() => dropKeyboard(this.document));

    const view = window.visualViewport;
    const check = () => this.check();
    const settle = () => {
      if (this.settling) clearTimeout(this.settling);
      this.settling = setTimeout(() => {
        this.settling = null;
        this.check();
      }, SETTLE_MS);
    };
    const passive = { passive: true };
    if (view) {
      view.addEventListener('scroll', check, passive);
      view.addEventListener('resize', check, passive);
      window.addEventListener('scroll', check, passive);
      this.document.addEventListener('focusin', check);
      this.document.addEventListener('focusout', settle);
    }
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      if (this.settling) clearTimeout(this.settling);
      view?.removeEventListener('scroll', check);
      view?.removeEventListener('resize', check);
      window.removeEventListener('scroll', check);
      this.document.removeEventListener('focusin', check);
      this.document.removeEventListener('focusout', settle);
      this.apply(0);
    });
  }

  private check(): void {
    const view = window.visualViewport;
    if (!view) return;
    const root = this.document.documentElement;
    const layout = Math.max(window.innerHeight, root.clientHeight);
    this.apply(this.settling || this.keyboardOpen() ? 0
      : stuckGap({ layout, visible: view.height, offsetTop: view.offsetTop, scale: view.scale }));
  }

  /** The amount field has the app's own keypad (inputmode="none"), not the iPhone's keyboard */
  private keyboardOpen(): boolean {
    const at = this.document.activeElement;
    return isTextField(at) && at?.getAttribute('inputmode') !== 'none';
  }

  /** Written only when it changes: on a healthy phone, never */
  private apply(gap: number): void {
    if (gap === this.gap) return;
    this.gap = gap;
    const root = this.document.documentElement;
    root.classList.toggle('vv-stuck', gap > 0);
    if (gap) root.style.setProperty('--vv-gap', gap + 'px');
    else root.style.removeProperty('--vv-gap');
  }
}
