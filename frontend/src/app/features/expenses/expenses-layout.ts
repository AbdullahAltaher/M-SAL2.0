import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';

import { ApiError } from '../../core/api/api-error';
import { BudgetsStore } from '../../core/data/budgets-store';
import { Boot } from '../../core/boot';
import { AppStatus } from '../../core/pwa/app-status';
import { weekdayDate } from '../../core/util/dates';
import { Icon } from '../../shared/components/icon';
import { Toasts } from '../../shared/toast/toast';
import { CycleSwitch } from './cycle-switch';
import { EntrySheets } from './entry-sheets';
import { ExpensesStore } from './expenses-store';

const TITLES: Record<string, string> = { entries: 'المصاريف', stats: 'الإحصاءات', pending: 'بانتظار المراجعة' };

/**
 * The Expenses section (M-SAL's renderExp): the selected screen and the floating bottom bar
 * with the + button. The cycle sits at the top of each screen, under its title, and scrolls with
 * it (cycle-switch.ts, DESIGN.md D-18, D-45); the home screen has no title, its account card says
 * where you are, and the other two keep theirs. One pill slides under the bar's current icon.
 */
@Component({
  selector: 'app-expenses-layout',
  imports: [RouterOutlet, RouterLink, Icon, CycleSwitch],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (title(); as t) {
      <div class="g-head">
        <h1 class="g-h1" dir="rtl">{{ t }}</h1>
        @if (subtitle()) {
          <div class="g-sub" dir="auto">{{ subtitle() }}</div>
        }
      </div>
    }
    @if (view() !== 'pending') {
      <div class="cyc-row"><app-cycle-switch /></div>
    }

    <router-outlet />
    <!-- room under the last item ("وصل الراتب" on the home screen) for the floating bar -->
    <div class="xbar-space" aria-hidden="true"></div>

    <nav #bar class="xbar" aria-label="التنقل في المصاريف">
      <!-- slides under the current icon (D-45) -->
      <span class="xpill" aria-hidden="true"></span>
      <a class="xi" routerLink="/expenses/home" aria-label="الرئيسية" [attr.aria-current]="view() === 'home' ? 'page' : null">
        <app-icon name="home" [size]="24" />
      </a>
      <a class="xi" routerLink="/expenses/entries" aria-label="المصاريف" [attr.aria-current]="view() === 'entries' ? 'page' : null">
        <app-icon name="list" [size]="24" />
      </a>
      @if (addsTo(); as day) {
        <span class="fab-hint" dir="rtl" aria-hidden="true">+ يضيف إلى {{ day }}</span>
      }
      <button class="fab" type="button" [attr.aria-label]="addsTo() ? 'إضافة مصروف إلى ' + addsTo() : 'إضافة مصروف'" (click)="sheets.add()"><app-icon name="plus" [size]="30" [sw]="2.2" /></button>
      <span class="xgap" aria-hidden="true"></span>
      <a class="xi" routerLink="/expenses/stats" aria-label="الإحصاءات" [attr.aria-current]="view() === 'stats' ? 'page' : null">
        <app-icon name="chart" [size]="24" />
      </a>
      <button class="xi" type="button" aria-label="المزيد" (click)="sheets.more()"><app-icon name="more" [size]="24" [sw]="3" /></button>
    </nav>
  `,
})
export class ExpensesLayout {
  protected readonly store = inject(ExpensesStore);
  protected readonly sheets = inject(EntrySheets);
  private readonly budgets = inject(BudgetsStore);
  private readonly toasts = inject(Toasts);
  private readonly router = inject(Router);
  private readonly status = inject(AppStatus);
  private readonly injector = inject(Injector);
  private readonly bar = viewChild<ElementRef<HTMLElement>>('bar');

  protected readonly view = signal(this.viewOf(this.router.url));
  protected readonly title = computed(() => TITLES[this.view()] ?? '');
  /** "+ يضيف إلى X" while another day is chosen (R-ENT-16) */
  protected readonly addsTo = computed(() => {
    const day = this.store.day();
    return day && day !== this.store.home()?.today ? weekdayDate(day) : null;
  });
  /** The account, when there is more than one */
  protected readonly subtitle = computed(() => (this.store.activeAccounts().length > 1 ? this.store.account()?.name ?? '' : ''));

  constructor() {
    const sub = this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((e) => this.view.set(this.viewOf(e.urlAfterRedirects)));
    // The pill under the current icon slides to the new one (transform only); none on "review"
    effect(() => {
      this.view();
      afterNextRender(() => this.placePill(), { injector: this.injector });
    });
    // The + sheet and the "more" sheet load while the home screen rests, so the first tap opens
    // them at once (D-45)
    let warm: ReturnType<typeof setTimeout> | undefined;
    void inject(Boot).gone.then(() => {
      warm = setTimeout(() => {
        void import('./entry-sheet');
        void import('./menu-sheets');
      }, 300);
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(warm));
    const onResize = () => this.placePill(true);
    window.addEventListener('resize', onResize, { passive: true });
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      window.removeEventListener('resize', onResize);
    });

    // Load the open budget's accounts and categories, then the home data on every change
    effect(() => {
      this.budgets.currentId();
      void this.store.ensureLoaded().then(() => this.store.refresh()).catch((e: ApiError) => this.toasts.show(e.message));
    });
    // Back on screen: fresh figures, and the messages that came meanwhile (B-22)
    effect(() => {
      if (this.status.back()) untracked(() => this.store.refresh());
    });
    effect(() => {
      this.store.changed();
      this.store.accountId();
      void this.store.loadHome().catch((e: ApiError) => this.toasts.show(e.message));
    });
  }

  private placePill(still = false): void {
    const bar = this.bar()?.nativeElement;
    const pill = bar?.querySelector<HTMLElement>('.xpill');
    if (!bar || !pill) return;
    const at = bar.querySelector<HTMLElement>('.xi[aria-current="page"]');
    // the first placement, and a resize, jump there; a change of tab slides
    if (still || !pill.classList.contains('ready')) pill.style.transition = 'none';
    if (at) pill.style.transform = `translateX(${at.offsetLeft}px)`;
    pill.classList.toggle('off', !at);
    void pill.offsetWidth;
    pill.style.transition = '';
    pill.classList.add('ready');
  }

  private viewOf(url: string): string {
    return url.includes('/entries') ? 'entries' : url.includes('/stats') ? 'stats' : url.includes('/pending') ? 'pending' : 'home';
  }
}
