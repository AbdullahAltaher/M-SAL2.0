import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';

import { environment } from '../../../environments/environment';

/**
 * Where the newer version stands:
 * "latest" (this is it), "checking" (asked, no answer yet), "loading" (there is one, and the
 * worker is fetching it), "ready" (one tap away), "unknown" (no connection, not asked yet).
 */
export interface UpdateState {
  at: 'unknown' | 'checking' | 'latest' | 'loading' | 'ready';
  /** The newer version's number; '' when it could not be read */
  version: string;
}

/** The version last shown to the user on this device */
const SEEN_KEY = 'msal2.version';
/** Written by the shell since the first version: without it, this is a new device, not an update */
const USED_KEY = 'msal2.tab';
/** The worker may see the new files a little after /version.json does (GitHub's cache) */
const RETRY_MS = 15_000;
const TRIES = 4;

/** Is version a ("1.8.1") newer than b? A cached, older answer is never offered as an update. */
export function isNewer(a: string, b: string): boolean {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

/**
 * Updates the user can see (DESIGN.md D-51). The app asks for the deployed version's number
 * (/version.json, a hundred bytes) when it opens and each time it comes back on screen, and says
 * at once that there is one, while the worker fetches it; the worker alone would ask some seconds
 * later and say nothing until it had everything. A version fetched before the app was closed
 * starts by itself the next time: {@link updated} says so then.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdate {
  /** Absent in tests; disabled in development and where there are no workers */
  private readonly worker = inject(SwUpdate, { optional: true });
  private readonly document = inject(DOCUMENT);

  readonly state = signal<UpdateState>({ at: 'unknown', version: '' });
  /** The version seen before this one, when the app has been updated since; null after {@link seen} */
  readonly updated = signal<string | null>(this.before());

  private workerHasIt = false;
  private asking: Promise<void> | null = null;
  private closed = false;

  constructor() {
    const visible = () => {
      if (this.document.visibilityState === 'visible') void this.check();
    };
    this.document.addEventListener('visibilitychange', visible);
    const sub = this.worker?.isEnabled ? this.worker.versionUpdates.subscribe((e) => {
      if (e.type !== 'VERSION_READY') return;
      this.workerHasIt = true;
      const { at, version } = this.state();
      if (at === 'loading') this.state.set({ at: 'ready', version });
      else void this.check();
    }) : null;
    inject(DestroyRef).onDestroy(() => {
      this.closed = true;
      this.document.removeEventListener('visibilitychange', visible);
      sub?.unsubscribe();
    });
    void this.check();
  }

  /** Asks now. One question at a time, and never back from "loading" or "ready". */
  check(): Promise<void> {
    return (this.asking ??= this.ask().finally(() => (this.asking = null)));
  }

  /** The new version, on the next load (never by itself while the app is in use). */
  async apply(): Promise<void> {
    try {
      if (this.worker?.isEnabled) await this.worker.activateUpdate();
    } finally {
      this.document.location.reload();
    }
  }

  /** The user has been told about this version. */
  seen(): void {
    this.updated.set(null);
    try {
      localStorage.setItem(SEEN_KEY, environment.version);
    } catch {
      // Private mode: nothing is kept
    }
  }

  private async ask(): Promise<void> {
    const known = this.state().version;
    const busy = () => this.state().at === 'loading' || this.state().at === 'ready';
    if (!busy()) this.state.set({ at: 'checking', version: '' });
    const version = await this.deployed();
    if (version === null) {
      // the worker has a new version even if its number could not be read
      if (this.workerHasIt) this.state.set({ at: 'ready', version: known });
      else if (!busy()) this.state.set({ at: 'unknown', version: '' });
      return;
    }
    if (!isNewer(version, environment.version)) {
      if (!busy()) this.state.set({ at: 'latest', version: '' });
      return;
    }
    if (busy() && version === known) return;
    this.state.set({ at: 'loading', version });
    void this.fetch(version);
  }

  /** Has the worker fetch it, then offers it. Without a worker, a reload is enough. */
  private async fetch(version: string): Promise<void> {
    for (let i = 0; i < TRIES && this.worker?.isEnabled && !this.workerHasIt; i++) {
      if (i) await new Promise((r) => setTimeout(r, RETRY_MS));
      if (this.closed || this.state().version !== version) return;
      if (await this.worker.checkForUpdate().catch(() => false)) break;
    }
    if (this.state().version === version) this.state.set({ at: 'ready', version });
  }

  private async deployed(): Promise<string | null> {
    try {
      const url = new URL(`version.json?t=${Date.now()}`, this.document.baseURI).href;
      const response = await fetch(url, { cache: 'no-store' });
      return response.ok ? ((await response.json()) as { version?: string }).version ?? null : null;
    } catch {
      return null;
    }
  }

  private before(): string | null {
    try {
      const last = localStorage.getItem(SEEN_KEY);
      if (last === environment.version) return null;
      if (last || localStorage.getItem(USED_KEY)) return last ?? '';
      localStorage.setItem(SEEN_KEY, environment.version);
    } catch {
      // Private mode: no way to know
    }
    return null;
  }
}
