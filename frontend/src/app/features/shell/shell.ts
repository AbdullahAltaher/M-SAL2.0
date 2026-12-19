import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';

import { environment } from '../../../environments/environment';
import { ApiError } from '../../core/api/api-error';
import { SupabaseAuth } from '../../core/auth/supabase-auth';
import { BudgetsStore } from '../../core/data/budgets-store';
import { Boot } from '../../core/boot';
import { AppLock } from '../../core/pwa/app-lock';
import { AppStatus } from '../../core/pwa/app-status';
import { AppUpdate } from '../../core/pwa/app-update';
import { SessionStore } from '../../core/session/session-store';
import { FloatingWallet } from '../../shared/components/floating-wallet';
import { Icon } from '../../shared/components/icon';
import { Dialogs } from '../../shared/sheet/dialogs';
import { SheetHost } from '../../shared/sheet/sheet-host';
import { Sheets } from '../../shared/sheet/sheets';
import { ToastHost, Toasts } from '../../shared/toast/toast';
import { LedgerStore } from '../budget/ledger-store';
import { Gratitude } from '../gratitude/gratitude';
import { GratitudeHost } from '../gratitude/gratitude-host';
import { LockScreen } from '../lock/lock-screen';
import { ImportExport } from '../settings/import-export';
import { LastTab } from './last-tab';


/**
 * The signed-in frame: the glass background, the shared header, the sheet host and the toast
 * host. The header (DESIGN.md D-08, D-14, D-45) is one short row: the person's name, which opens
 * the people menu, the saved mark in the budget, and the section switch (D-03), whose pill slides
 * while the page slides with it (D-32, app.config.ts). It slides away while reading down and
 * comes back on the way up. The cycle (D-18) sits at the top of the Expenses pages.
 */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, SheetHost, ToastHost, LockScreen, Icon, FloatingWallet, GratitudeHost],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shell.html',
  host: { '(document:pointerdown)': 'outside($event)' },
})
export class Shell {
  protected readonly budgets = inject(BudgetsStore);
  protected readonly ledger = inject(LedgerStore);
  private readonly session = inject(SessionStore);
  private readonly auth = inject(SupabaseAuth);
  protected readonly status = inject(AppStatus);
  protected readonly updates = inject(AppUpdate);
  protected readonly lock = inject(AppLock);
  private readonly dialogs = inject(Dialogs);
  private readonly sheets = inject(Sheets);
  private readonly gratitude = inject(Gratitude);
  private readonly toasts = inject(Toasts);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly expenses = signal(false);
  /** The admin screen belongs to neither tab, and hides the budget-only header parts */
  protected readonly admin = signal(false);
  /** The Expenses home screen, the only one with the floating wallet (D-09) */
  protected readonly home = signal(false);
  /** Screens that only show data: home, the entries, stats and the budget (not review or admin) */
  private readonly calm = signal(false);
  protected readonly menuOpen = signal(false);
  /** The header has slid away while reading down the page (D-45) */
  protected readonly away = signal(false);
  protected readonly savedOn = signal(false);
  protected readonly io = inject(ImportExport);
  /** M-SAL's export banner (R-IO-01): until an export, or closed for this visit */
  protected readonly reminderClosed = signal(false);
  protected readonly exportReminder = computed(() => {
    const r = this.session.user()?.exportReminder;
    return r?.due && !this.reminderClosed() ? r : null;
  });

  /** Nothing is in progress: no sheet or card open, not locked, on a screen that only shows data */
  private readonly idle = computed(() => this.calm() && !this.sheets.current() && !this.gratitude.card() && !this.lock.locked());
  /** "تحديث X يتحمّل…" from the moment it is known, then "متوفر" with its button (D-51) */
  protected readonly updateOffer = computed(() => {
    const { at, version } = this.updates.state();
    return (at === 'loading' || at === 'ready') && this.idle() ? { v: version, ready: at === 'ready' } : null;
  });
  protected readonly updating = signal(false);

  constructor() {
    void this.budgets.load().catch((e: ApiError) => this.toasts.show(e.message));
    this.applySection(this.router.url);
    const sub = this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((e) => this.applySection(e.urlAfterRedirects));

    // While the page scrolls, the wallet behind the glass rests, so the iPhone only moves the page.
    // The marks go on the background only, so a scroll never restyles the whole page (D-44).
    const root = this.document.documentElement;
    const bg = () => this.host.nativeElement.querySelector<HTMLElement>('.xbg');
    let still: ReturnType<typeof setTimeout> | null = null;
    // The header slides away going down and comes back going up (D-45): moved by transform only,
    // so the page under it is never laid out again. Small moves (a finger resting) change nothing.
    let lastY = window.scrollY;
    const onScroll = () => {
      bg()?.classList.add('x-busy');
      if (still) clearTimeout(still);
      still = setTimeout(() => bg()?.classList.remove('x-busy'), 300);
      const y = Math.max(0, window.scrollY);
      const dy = y - lastY;
      if (y < 72) {
        this.away.set(false);
        lastY = y;
      } else if (Math.abs(dy) >= 10) {
        this.away.set(dy > 0 && !this.menuOpen());
        lastY = y;
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });

    // Under a sheet or a thanks card (both glass) the wallet rests too
    effect(() => root.classList.toggle('x-held', !!this.sheets.current() || !!this.gratitude.card()));
    // The cards are frosted only where the wallet floats behind them (D-45, glass.css)
    effect(() => root.classList.toggle('x-wallet', this.home()));
    // The people menu opens with the header in view
    effect(() => {
      if (this.menuOpen()) this.away.set(false);
    });

    // "تم التحديث": once after each update, also one that came by itself at opening (D-51)
    const shown = signal(false);
    void inject(Boot).gone.then(() => shown.set(true));
    effect(() => {
      const since = this.updates.updated();
      if (since === null || !shown() || !this.idle()) return;
      untracked(() => {
        this.updates.seen();
        this.toasts.show('تم التحديث إلى ' + environment.version, { action: { label: 'شو الجديد', run: () => void this.whatsNew(since) } });
      });
    });

    // Nothing in the background moves while the app is not on screen
    const onVisibility = () => bg()?.classList.toggle('x-paused', this.document.hidden);
    this.document.addEventListener('visibilitychange', onVisibility);

    // "محفوظ" lights up briefly after each save
    let timer: ReturnType<typeof setTimeout> | null = null;
    effect(() => {
      if (!this.budgets.savedAt()) return;
      this.savedOn.set(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => this.savedOn.set(false), 1200);
    });

    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      window.removeEventListener('scroll', onScroll);
      this.document.removeEventListener('visibilitychange', onVisibility);
      root.classList.remove('x-held', 'x-wallet');
      if (still) clearTimeout(still);
    });
  }

  /** Budget edits waiting to save go first, then the new version loads. */
  protected async update(): Promise<void> {
    if (this.updating()) return;
    this.updating.set(true);
    await this.ledger.flushAll().catch(() => undefined);
    await this.updates.apply();
  }

  private async whatsNew(since: string): Promise<void> {
    const { WhatsNewSheet } = await import('../settings/whats-new-sheet');
    void this.sheets.open(WhatsNewSheet, 'شو الجديد', { since });
  }

  /** Face ID failed: the lock goes, and the email sign-in decides (SCREENS.md S-03). */
  protected async signOutFromLock(): Promise<void> {
    this.lock.disable();
    this.session.clear();
    await this.auth.signOut();
    await this.router.navigateByUrl('/login');
  }

  protected show(tab: 'budget' | 'expenses'): void {
    void this.router.navigateByUrl(tab === 'budget' ? '/budget' : '/expenses/home');
  }

  protected toggleMenu(): void {
    this.menuOpen.update((open) => !open);
  }

  protected closeMenu(): void {
    this.menuOpen.set(false);
  }

  /** A tap anywhere outside the name and its menu closes the menu. */
  protected outside(event: Event): void {
    if (!this.menuOpen()) return;
    const row = this.host.nativeElement.querySelector('.top-row');
    if (!row?.contains(event.target as Node)) this.closeMenu();
  }

  protected async pick(id: string): Promise<void> {
    this.closeMenu();
    if (id === this.budgets.currentId()) return;
    await this.ledger.flushAll();
    await this.run(() => this.budgets.select(id));
  }

  protected async add(): Promise<void> {
    this.closeMenu();
    const name = await this.dialogs.prompt('اسم الشخص الجديد:', '', 'شخص جديد');
    if (name) await this.run(() => this.ledger.flushAll().then(() => this.budgets.create(name)));
  }

  protected async rename(): Promise<void> {
    this.closeMenu();
    const current = this.budgets.current();
    if (!current) return;
    const name = await this.dialogs.prompt('الاسم الجديد:', current.name, 'إعادة تسمية');
    if (name) await this.run(async () => {
      await this.ledger.flushAll();
      await this.budgets.rename(current.id, name);
      await this.ledger.load();
    });
  }

  /** The last budget cannot be deleted (R-BUD-06). */
  protected async remove(): Promise<void> {
    this.closeMenu();
    const current = this.budgets.current();
    if (!current) return;
    if (this.budgets.list().length <= 1) {
      this.toasts.show('ما يمكن حذف آخر شخص. أضف شخص ثاني أول.');
      return;
    }
    if (!(await this.dialogs.confirm(`حذف «${current.name}» وكل بياناته نهائيًا؟ الأفضل تسوي تصدير قبل.`, 'حذف الشخص', 'حذف'))) return;
    await this.run(() => this.budgets.remove(current.id));
  }

  private async run(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch (e) {
      this.toasts.show((e as ApiError).message);
    }
  }

  private applySection(url: string): void {
    const expenses = url.startsWith('/expenses');
    this.expenses.set(expenses);
    this.admin.set(url.startsWith('/admin'));
    this.home.set(url.startsWith('/expenses/home'));
    this.calm.set(/^\/(budget|expenses\/(home|entries|stats))([/?#]|$)/.test(url));
    this.menuOpen.set(false);
    this.away.set(false);
    if (url.startsWith('/budget') || expenses) LastTab.remember(expenses ? 'expenses' : 'budget');
  }
}
