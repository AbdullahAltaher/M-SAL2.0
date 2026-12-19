import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';

import { showBadge } from './app-badge';

/**
 * The app's own state: the connection, for the banner (SCREENS.md section 7); updates are in
 * app-update.ts. Also clears the number on the app icon when the app is opened (the daily
 * reminder's), and says so in {@link back}: the Expenses section then reloads and puts back the
 * messages waiting for review (BANK-SMS.md B-22).
 */
@Injectable({ providedIn: 'root' })
export class AppStatus {
  private readonly document = inject(DOCUMENT);

  readonly online = signal(navigator.onLine);
  /** Bumped each time the app comes back on screen */
  readonly back = signal(0);

  constructor() {
    const online = () => this.online.set(true);
    const offline = () => this.online.set(false);
    const visible = () => {
      if (this.document.visibilityState !== 'visible') return;
      showBadge(0);
      this.back.update((n) => n + 1);
    };
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    this.document.addEventListener('visibilitychange', visible);
    showBadge(0);

    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      this.document.removeEventListener('visibilitychange', visible);
    });
  }
}
