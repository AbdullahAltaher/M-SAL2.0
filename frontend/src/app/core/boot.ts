import { inject, Injectable } from '@angular/core';
import { PreloadingStrategy, Route } from '@angular/router';
import { Observable, from, switchMap } from 'rxjs';

import { isStandalone } from './pwa/device';

/** The start screen's fade (index.html, "#boot.out"), and a breath */
const FADE_MS = 1000;
/** The app under it is painted this long before the fade, so the fade does not wait for it */
const PAINT_MS = 350;

let finish: () => void;
const gone = new Promise<void>((resolve) => (finish = resolve));

/** When the start screen has gone: what is not needed before then waits for it (D-50) */
@Injectable({ providedIn: 'root' })
export class Boot {
  readonly gone = gone;
}

/**
 * The animated start in index.html fades out once Angular is up. In the installed app it plays
 * to the end (about 2.9s from launch, then a 0.9s fade); in a browser tab, or with "reduce
 * motion", it waits for nothing. A faster one was tried and the owner wanted this pace (D-45).
 */
export function hideBoot(): void {
  const root = document.documentElement;
  const boot = document.getElementById('boot');
  if (!boot) {
    root.classList.remove('x-boot');
    finish();
    return;
  }
  const reduced = matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const left = Math.max(0, (isStandalone() && !reduced ? 2900 : 0) - performance.now());
  setTimeout(() => root.classList.remove('x-boot'), Math.max(0, left - PAINT_MS));
  setTimeout(() => {
    boot.classList.add('out');
    setTimeout(() => {
      boot.remove();
      finish();
    }, FADE_MS);
  }, left);
}

/** The other screens load in the background (D-45), once the start screen has gone */
@Injectable({ providedIn: 'root' })
export class PreloadAfterBoot implements PreloadingStrategy {
  private readonly boot = inject(Boot);

  preload(_route: Route, load: () => Observable<unknown>): Observable<unknown> {
    return from(this.boot.gone).pipe(switchMap(load));
  }
}
