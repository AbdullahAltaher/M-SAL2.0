import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, linkedSignal, output, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { Api } from '../../core/api/api';
import { ApiError } from '../../core/api/api-error';
import { Category, Entry, NameDetails, PendingEntry } from '../../core/api/models';
import { dropKeyboard } from '../../core/pwa/keyboard';
import { SessionStore } from '../../core/session/session-store';
import { sliceVar } from '../../core/util/chart';
import { addDays, dayLabel, parseDate, weekdayDate } from '../../core/util/dates';
import { Icon } from '../../shared/components/icon';
import { MoneyView } from '../../shared/components/money';
import { slideCards } from '../../shared/motion/slide-cards';
import { smoothRoom } from '../../shared/motion/smooth-room';
import { Toasts } from '../../shared/toast/toast';
import { Gratitude } from '../gratitude/gratitude';
import { BankDiffBar } from './bank-diff-bar';
import { flyCoin, untilCoinLands } from './coin-flight';
import { DetailField, detailsOf } from './detail-field';
import { EntrySheets } from './entry-sheets';
import { ExpensesStore } from './expenses-store';
import { cleanMerchant } from './pending-label';

/*
 * Approving is one chain, each step starting as the one before it ends (D-48): the card draws in
 * to its button, the coin leaves it and lands on the home tab, home opens, then the thanks card.
 */
/** The card's way out (glass.css ".pc.leaving") */
const LEAVE_MS = 300;
/** The coin leaves while the card is still drawing in to it */
const TAKEOFF_MS = 140;
/** The home page's way in (glass.css "to-home", .52s) and a moment to see it, before the thanks card */
const HOME_SETTLED_MS = 950;
/** The longest wait for home's new figures before opening it anyway */
const HOME_WAIT_MS = 1300;

const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** What a card asks its page to do. */
export interface CardDone {
  id: string;
  kind: 'approve' | 'ignore';
  /**
   * The server's answer, still on its way when the card has gone (D-43): the entry made by
   * "اعتماد", or nothing for "تجاهل". If it fails, the card comes back by itself with the reason.
   */
  request: Promise<Entry | undefined>;
  /** The category the merchant was remembered for (B-16) */
  remembered?: string;
}

/**
 * One bank message waiting for review, as a card (BANK-SMS.md B-18, "الشكل أ"): the category's
 * tile, the merchant, the time and the amount; the category chip (changed with a tap, then
 * "تذكّر هذه الجهة"); the description with the category's suggestions; "نص الرسالة" to see the
 * bank's message as it came; and اعتماد or تجاهل. Approving needs a category and a description.
 */
@Component({
  selector: 'app-pending-card',
  imports: [Icon, MoneyView, DetailField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pc', '[class.leaving]': 'leaving()', '[class.approved]': 'approved()', '[class.gone]': 'gone()', role: 'listitem' },
  template: `
    <div class="pc-head">
      <span class="x-tile pc-tile" aria-hidden="true" [style.--c]="color()">{{ cat()?.emoji ?? '؟' }}</span>
      <span class="pc-main">
        <span class="pc-merchant" dir="ltr">{{ entry().merchant }}</span>
        <span class="pc-when" dir="rtl">{{ when() }}</span>
      </span>
      <span class="pc-amt"><app-money [value]="entry().amount" /></span>
    </div>

    <div class="pc-catrow">
      <button class="pc-chip" type="button" [class.empty]="!cat()" [attr.aria-expanded]="picking()" (click)="picking.set(!picking()); dating.set(false)">
        @if (cat(); as c) {
          <span class="e" aria-hidden="true">{{ c.emoji }}</span><span dir="rtl">{{ c.name }}</span>
        } @else {
          <app-icon name="tag" [size]="16" /><span dir="rtl">اختر الفئة</span>
        }
        <app-icon name="chevD" [size]="14" [sw]="2.4" />
      </button>
      <!-- the day it counts on: the day it arrived, or another (B-21) -->
      <button class="pc-chip pc-date" type="button" [class.moved]="date() !== entry().entryDate" [attr.aria-expanded]="dating()"
              [attr.aria-label]="'اليوم: ' + dateLabel()" (click)="dating.set(!dating()); picking.set(false)">
        <app-icon name="calendar" [size]="15" /><span dir="rtl">{{ dateLabel() }}</span><app-icon name="chevD" [size]="14" [sw]="2.4" />
      </button>
      @if (entry().askEachTime && !cat()) {
        <span class="pc-hint" dir="rtl">جهة تختار فئتها كل مرة</span>
      } @else if (suggested() && cat()?.id === entry().categoryId) {
        <span class="pc-hint" dir="rtl">مقترحة</span>
      }
    </div>
    @if (dating()) {
      <div class="g-dchips pc-dates" role="group" aria-label="اليوم">
        <button class="g-dchip" type="button" [attr.aria-pressed]="date() === today()" (click)="setDate(today())">اليوم</button>
        <button class="g-dchip" type="button" [attr.aria-pressed]="date() === yesterday()" (click)="setDate(yesterday())">أمس</button>
        <label class="g-dchip" [attr.data-on]="otherDate() ? '1' : '0'">
          <span dir="rtl">{{ otherDate() ? shortDate(date()) : 'تاريخ آخر' }}</span>
          <input #dateField class="g-date-in" type="date" dir="ltr" aria-label="تاريخ آخر" [value]="date()"
                 (click)="openPicker(dateField)" (change)="setDate(dateField.value)">
        </label>
      </div>
    }
    @if (picking()) {
      <div class="g-chips pc-cats" role="group" aria-label="الفئة">
        @for (c of categories(); track c.id) {
          <button class="g-fchip" type="button" [attr.aria-pressed]="c.id === categoryId()" (click)="pick(c.id)">
            <span class="e" aria-hidden="true">{{ c.emoji }}</span><span dir="rtl">{{ c.name }}</span>
          </button>
        }
      </div>
    }
    @if (canRemember()) {
      <div class="pc-remember">
        <span class="pc-rl" dir="rtl">تذكّر هذه الجهة<small>المرة القادمة تُقترح {{ cat()?.name }}</small></span>
        <button class="st-switch" type="button" role="switch" [attr.aria-checked]="remember()" aria-label="تذكّر هذه الجهة"
                (click)="remember.set(!remember())"></button>
      </div>
    }

    <input #nameField class="field g-field pc-name" type="text" [attr.dir]="name() ? 'auto' : 'rtl'" enterkeyhint="done" autocomplete="off"
           placeholder="الوصف: ريوق، غداء…" aria-label="الوصف" maxlength="200" [class.bad]="bad()"
           [value]="name()" (input)="setName(nameField.value)" (keydown.enter)="$event.preventDefault(); nameField.blur()">
    @if (suggestions().length) {
      <div class="g-chips pc-sugg" role="group" aria-label="اقتراحات الوصف">
        @for (s of suggestions(); track s) {
          <button class="g-fchip" type="button" [attr.aria-pressed]="name() === s" (click)="setName(s)"><span dir="auto">{{ s }}</span></button>
        }
      </div>
    }

    <app-detail-field [smooth]="false" [(value)]="detail" [(open)]="detailing" [options]="detailOptions()" (entered)="$event.blur()" />

    <button class="pc-smstog" type="button" [attr.aria-expanded]="showText()" (click)="showText.set(!showText())">
      <app-icon name="message" [size]="16" /><span dir="rtl">نص الرسالة</span><app-icon name="chevD" [size]="14" [sw]="2.4" />
    </button>
    @if (showText()) {
      <p class="pc-sms" dir="ltr">{{ entry().smsText }}</p>
    }

    @if (hint()) {
      <p class="pc-err" role="alert" dir="rtl">{{ hint() }}</p>
    }
    <div class="pc-acts">
      <button #ok class="g-btn primary" type="button" [attr.aria-disabled]="!canApprove() || busy()" (click)="approve(ok)">اعتماد</button>
      <button class="g-btn" type="button" [disabled]="busy()" (click)="ignore()">تجاهل</button>
    </div>
  `,
})
export class PendingCard {
  private readonly api = inject(Api);
  private readonly store = inject(ExpensesStore);
  private readonly session = inject(SessionStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly entry = input.required<PendingEntry>();
  /** The categories to pick from, most used first */
  readonly categories = input.required<Category[]>();
  readonly today = input('');
  readonly showAccount = input(false);
  readonly done = output<CardDone>();
  /** The coin leaves now, from the approve button */
  readonly takeoff = output<Element>();

  /** The suggestion until the user picks another (B-18) */
  protected readonly categoryId = linkedSignal(() => this.entry().categoryId);
  protected readonly name = signal('');
  /** Optional: what it was for, when several come from one place (D-60) */
  protected readonly detail = signal('');
  protected readonly detailing = signal(false);
  private readonly details = signal<NameDetails[]>([]);
  protected readonly detailOptions = computed(() => detailsOf(this.details(), this.name()),
    { equal: (a, b) => a.length === b.length && a.every((v, i) => v === b[i]) });
  protected readonly remember = signal(false);
  protected readonly picking = signal(false);
  /** The day the entry counts on: the day it arrived, unless picked (B-21) */
  protected readonly date = linkedSignal(() => this.entry().entryDate);
  protected readonly dating = signal(false);
  protected readonly yesterday = computed(() => (this.today() ? addDays(this.today(), -1) : ''));
  protected readonly otherDate = computed(() => this.date() !== this.today() && this.date() !== this.yesterday());
  protected readonly dateLabel = computed(() => {
    const d = this.date();
    return d === this.today() ? 'اليوم' : d === this.yesterday() ? 'أمس' : this.shortDate(d);
  });
  protected readonly showText = signal(false);
  protected readonly suggestions = signal<string[]>([]);
  protected readonly busy = signal(false);
  protected readonly bad = signal(false);
  protected readonly hint = signal('');
  protected readonly leaving = signal(false);
  /** Leaving by "اعتماد": it draws in to its button, where the coin starts */
  protected readonly approved = signal(false);
  /** Gone from the list while the server answers; back if it fails */
  protected readonly gone = signal(false);

  protected readonly cat = computed(() => this.store.categories().find((c) => c.id === this.categoryId()) ?? null);
  protected readonly suggested = computed(() => !!this.entry().categoryId);
  protected readonly color = computed(() => {
    const i = this.store.categories().findIndex((c) => c.id === this.categoryId());
    return i < 0 ? 'var(--x-muted)' : sliceVar(i);
  });
  /** "Remember" only after a change from the suggestion, and never for "pick every time" (B-15, B-16) */
  protected readonly canRemember = computed(() =>
    !!this.categoryId() && this.categoryId() !== this.entry().categoryId && !this.entry().askEachTime);
  protected readonly canApprove = computed(() => !!this.categoryId() && this.name().trim() !== '');
  protected readonly when = computed(() => {
    const e = this.entry();
    const parts = [dayLabel(e.entryDate, this.today()) + ' ' + this.time(e.receivedAt)];
    if (this.showAccount()) {
      const account = this.store.accounts().find((a) => a.id === e.accountId);
      if (account) parts.push(account.name);
    }
    return parts.join(' · ');
  });

  constructor() {
    // Whatever opens or closes in the card, the rest slides to its place (D-56). This runs before
    // the card is drawn again, so the old places are still on screen to be measured.
    effect(() => {
      this.picking();
      this.dating();
      this.showText();
      this.canRemember();
      this.suggestions();
      this.detailing();
      if (this.detailing()) this.detailOptions();
      this.hint();
      const list = this.host.nativeElement.parentElement;
      if (list) untracked(() => slideCards(list, this.injector));
    });
    // The description's suggestions follow the category; one suggestion alone is taken (D-20)
    effect(() => {
      const categoryId = this.categoryId();
      const budgetId = this.store.budgetId();
      if (!categoryId || !budgetId) {
        this.suggestions.set([]);
        this.details.set([]);
        return;
      }
      void this.api.suggestions(budgetId, categoryId).then((r) => {
        if (categoryId !== this.categoryId()) return;
        this.suggestions.set(r.suggestions);
        this.details.set(r.details ?? []);
        if (r.suggestions.length === 1 && !this.name().trim()) this.name.set(r.suggestions[0]);
      }, () => this.suggestions.set([]));
    });
  }

  protected pick(id: string): void {
    this.categoryId.set(id);
    this.picking.set(false);
    this.hint.set('');
    if (id === this.entry().categoryId) this.remember.set(false);
  }

  protected setDate(d: string): void {
    if (!parseDate(d)) return;
    this.date.set(d);
    this.dating.set(false);
    this.hint.set('');
  }

  protected openPicker(input: HTMLInputElement): void {
    try {
      input.showPicker?.();
    } catch {
      // The native tap already opens it
    }
  }

  protected shortDate(d: string): string {
    return parseDate(d) ? weekdayDate(d) : 'تاريخ آخر';
  }

  protected setName(value: string): void {
    this.name.set(value);
    this.bad.set(false);
    this.hint.set('');
  }

  protected approve(button: Element): void {
    if (this.busy()) return;
    const categoryId = this.categoryId();
    if (!categoryId) {
      this.hint.set('اختر فئة قبل الاعتماد.');
      this.picking.set(true);
      return;
    }
    if (!this.name().trim()) {
      this.hint.set('اكتب وصف');
      this.bad.set(false);
      requestAnimationFrame(() => this.bad.set(true));
      return;
    }
    this.busy.set(true);
    this.hint.set('');
    const remember = this.canRemember() && this.remember();
    const request = this.api.approvePending(this.entry().id, { categoryId, name: this.name().trim(), detail: this.detail().trim(), remember, entryDate: this.date() });
    this.leave({ id: this.entry().id, kind: 'approve', request, remembered: remember ? categoryId : undefined }, button);
  }

  protected ignore(): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.hint.set('');
    const request = this.api.ignorePending(this.entry().id).then(() => undefined);
    this.leave({ id: this.entry().id, kind: 'ignore', request });
  }

  /**
   * The card leaves at the tap, without waiting for the server (D-43); the page
   * drops it when the answer comes. If the answer is an error, the card comes back as it was,
   * with the reason, so nothing typed is lost.
   */
  private leave(result: CardDone, button?: Element): void {
    this.approved.set(!!button);
    this.leaving.set(true);
    // a tap on a button leaves the iPhone's keyboard open, and the card goes with its field (D-54)
    dropKeyboard();
    const still = reduceMotion();
    let failed = false;
    result.request.catch((e: ApiError) => {
      failed = true;
      this.gone.set(false);
      this.leaving.set(false);
      this.busy.set(false);
      this.hint.set(e.message);
    });
    if (button) setTimeout(() => failed || this.takeoff.emit(button), still ? 0 : TAKEOFF_MS);
    setTimeout(() => {
      if (failed) return;
      this.gone.set(true);
      this.done.emit(result);
    }, still ? 0 : LEAVE_MS);
  }

  /** The time it arrived, in the user's time zone (rule 14). */
  private time(iso: string): string {
    try {
      return new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit', minute: '2-digit', hour12: false, timeZone: this.session.user()?.timeZone || undefined,
      }).format(new Date(iso));
    } catch {
      return '';
    }
  }
}

/**
 * "بانتظار المراجعة" (BANK-SMS.md B-18): the bank messages read by the iPhone shortcut, newest
 * first, each approved alone (B-09) or ignored (B-05). They are not entries until approved
 * (B-06). Approving plays the usual save motion when the entry lands in the cycle on screen
 * (D-10), and with the last card gone the page goes back home.
 */
@Component({
  selector: 'app-pending-view',
  imports: [PendingCard, RouterLink, BankDiffBar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- the bank against the app (B-24), here too while the requests are reviewed -->
    <app-bank-diff-bar />
    @if (list(); as l) {
      @if (l.length) {
        <p class="pc-intro" dir="rtl">اعتمد العملية لتُضاف لمصاريفك، أو تجاهلها إذا ما تبي تسجّلها.
          <button class="g-link pc-paste" type="button" (click)="sheets.pasteSms()">الصق رسالة فاتت</button></p>
        <div class="pc-list" role="list" aria-label="بانتظار المراجعة">
          @for (p of l; track p.id) {
            <app-pending-card [entry]="p" [categories]="categories()" [today]="today()" [showAccount]="multi()"
                              (takeoff)="onTakeoff(p, $event)" (done)="onDone($event)" />
          }
        </div>
      } @else if (!reviewed()) {
        <!-- only when the page opened with nothing to review: after the last card it goes home at once -->
        <div class="pc-empty">
          <p class="g-none" dir="rtl">لا توجد طلبات بانتظار المراجعة.</p>
          <button class="g-link" type="button" (click)="sheets.pasteSms()">الصق رسالة فاتت</button>
          <a class="g-btn" routerLink="/expenses/home">رجوع للرئيسية</a>
        </div>
      }
    } @else if (failed()) {
      <p class="g-none" dir="rtl">{{ failed() }}</p>
    }
  `,
})
export class PendingView {
  protected readonly sheets = inject(EntrySheets);
  private readonly api = inject(Api);
  private readonly store = inject(ExpensesStore);
  private readonly toasts = inject(Toasts);
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);
  private readonly gratitude = inject(Gratitude);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  /** A card was approved or ignored on this visit: an empty list then goes home, not to "nothing to review" */
  protected readonly reviewed = signal(false);
  /** Approved on this visit: the thanks card comes once, after the last request (D-42) */
  private approved: Entry[] = [];
  private left = false;
  /** The last request is done and home is next: the thanks card speaks, not a message */
  private closing = false;

  protected readonly list = signal<PendingEntry[] | null>(null);
  protected readonly failed = signal('');
  private readonly order = signal<string[]>([]);

  protected readonly today = computed(() => this.store.home()?.today ?? this.session.today() ?? '');
  protected readonly multi = computed(() => this.store.activeAccounts().length > 1);
  /** The visible categories, most used first, as in the entry sheet (R-ENT-15) */
  protected readonly categories = computed(() => {
    const order = this.order();
    const rank = (id: string) => (order.indexOf(id) < 0 ? order.length : order.indexOf(id));
    return this.store.categories().filter((c) => !c.isHidden).sort((a, b) => rank(a.id) - rank(b.id) || a.sortOrder - b.sortOrder);
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.left = true));
    // the bank's bar comes or goes above the requests (D-57)
    smoothRoom(() => [this.store.home()?.bankBalance?.diff, this.store.home()?.skippedGone].join(), 'app-bank-diff-bar');
    effect(() => {
      const budgetId = this.store.budgetId();
      // a pasted message (B-23) joins the list
      this.store.pasted();
      if (!budgetId) return;
      void this.load(budgetId);
      void this.api.quick(budgetId).then((q) => this.order.set(q.categoryOrder), () => undefined);
    });
  }

  private async load(budgetId: string): Promise<void> {
    try {
      this.list.set(await this.api.pendingEntries(budgetId));
      this.failed.set('');
    } catch (e) {
      this.failed.set((e as ApiError).message);
    }
  }

  /** The coin flies to the home tab, where the account card is (D-10), for this account */
  protected onTakeoff(card: PendingEntry, button: Element): void {
    if (card.accountId !== this.store.accountId()) return;
    flyCoin(button, document.querySelector('.xbar a.xi'));
  }

  /**
   * The card has gone at the tap (D-43), and the list, the figures and the thanks follow the
   * server's answer. A failed answer brings the card back by itself.
   */
  protected onDone(done: CardDone): void {
    this.closeGap();
    done.request.then((entry) => this.settled(done, entry), () => {
      // the card comes back by itself (PendingCard.leave): the cards under it make room again
      this.closeGap();
    });
  }

  /**
   * The cards under one that goes (or comes back) slide to their new place, instead of jumping
   * there in one frame (D-44). Transform only, so the phone does not lay the page out again.
   */
  private closeGap(): void {
    const list = this.host.nativeElement.querySelector('.pc-list');
    if (!list || reduceMotion()) return;
    const cards = [...list.children] as HTMLElement[];
    const before = new Map(cards.map((c) => [c, c.getBoundingClientRect().top]));
    afterNextRender(() => {
      for (const c of cards) {
        if (!c.isConnected || c.classList.contains('gone')) continue;
        const dy = (before.get(c) ?? 0) - c.getBoundingClientRect().top;
        if (Math.abs(dy) < 1) continue;
        c.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 560, easing: 'cubic-bezier(.45,.05,.15,1)' });
      }
    }, { injector: this.injector });
  }

  private settled(done: CardDone, entry: Entry | undefined): void {
    this.reviewed.set(true);
    const list = this.list() ?? [];
    const card = list.find((p) => p.id === done.id);
    const rest = list.filter((p) => p.id !== done.id);
    // A merchant remembered on one card is suggested on its other cards at once (B-16)
    if (done.remembered && card) {
      const name = cleanMerchant(card.merchant);
      this.list.set(rest.map((p) => (cleanMerchant(p.merchant) === name
        ? { ...p, categoryId: done.remembered ?? null, askEachTime: false } : p)));
    } else if (rest.length) {
      this.list.set(rest);
    }

    const home = rest.length ? null : this.store.nextHome(HOME_WAIT_MS);
    if (entry) {
      this.approved.push(entry);
      this.store.jumpTo(entry);
    } else {
      this.store.refresh();
    }
    // The message comes as the coin lands; after the last request the thanks card says it instead
    this.closing = !!home && this.approved.length > 0;
    setTimeout(() => {
      if (this.closing) return;
      if (entry) this.toasts.show('أُضيف: ', { money: entry.amount });
      else this.toasts.show('تم التجاهل');
    }, untilCoinLands());
    if (home) void this.goHome(done.id, home, entry);
  }

  /**
   * After the last card: home opens as the coin lands on its tab, with its new figures already
   * there (D-48), so it does not move under the eye; then the thanks card (D-42). The page keeps
   * its words until then, instead of emptying in one frame.
   */
  private async goHome(last: string, home: Promise<void>, entry: Entry | undefined): Promise<void> {
    await Promise.all([home, new Promise((r) => setTimeout(r, untilCoinLands()))]);
    const rest = (this.list() ?? []).filter((p) => p.id !== last);
    // A message pasted meanwhile (B-23) keeps the page open
    if (rest.length) {
      this.closing = false;
      this.list.set(rest);
      return;
    }
    if (entry) this.store.markFresh(entry.id);
    if (this.approved.length) {
      const one = this.approved.length === 1 ? this.approved[0] : null;
      this.gratitude.added(one ? 'أُضيف' : 'انتهت المراجعة', one?.amount ?? null, HOME_SETTLED_MS);
      this.approved = [];
    }
    // No "nothing to review" on the way; home shows the difference from the bank if there is one
    // (B-24). Not if the user has gone to another page meanwhile
    if (!this.left) void this.router.navigateByUrl('/expenses/home');
  }
}
