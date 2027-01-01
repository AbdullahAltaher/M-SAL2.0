import { ApplicationRef, ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, model, output, untracked, viewChild } from '@angular/core';

import { NameDetails } from '../../core/api/models';
import { dropKeyboard } from '../../core/pwa/keyboard';
import { searchKey } from '../../core/util/text';
import { Icon } from '../../shared/components/icon';
import { fadeOut, smoothRoom } from '../../shared/motion/smooth-room';

/** What was written before under this description, in any spelling of it */
export function detailsOf(all: NameDetails[], name: string): string[] {
  const key = searchKey(name);
  return key ? all.find((d) => searchKey(d.name) === key)?.details ?? [] : [];
}

/**
 * The optional detail under a description (DESIGN.md D-60): bills that all come from "فواتير Apple"
 * each say what they were for. A small button until it is wanted, then a box with what was written
 * before under the same description. In the entry sheet and on the review cards.
 */
@Component({
  selector: 'app-detail-field',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shown()) {
      <div class="df-box">
        <div class="df-head">
          <span class="g-lab" dir="rtl">التفصيل</span>
          <button class="df-x" type="button" aria-label="امسح التفصيل" (click)="clear()"><app-icon name="close" [size]="16" /></button>
        </div>
        @if (options().length) {
          <div class="g-chips df-chips" role="group" aria-label="اقتراحات التفصيل">
            @for (o of options(); track o) {
              <button class="g-fchip" type="button" [attr.aria-pressed]="value() === o" (click)="value.set(o)"><span dir="auto">{{ o }}</span></button>
            }
          </div>
        }
        <input #field class="field g-field df-in" type="text" [attr.dir]="value() ? 'auto' : 'rtl'" enterkeyhint="done" autocomplete="off"
               placeholder="+ اكتب تفصيل" aria-label="التفصيل" maxlength="100" [value]="value()" (input)="write(field.value)"
               (focus)="typing.emit(true)" (blur)="typing.emit(false)" (keydown.enter)="$event.preventDefault(); entered.emit(field)">
      </div>
    } @else {
      <button class="df-add" type="button" (click)="start()"><app-icon name="plus" [size]="15" [sw]="2.4" /><span dir="rtl">أضف تفصيل (اختياري)</span></button>
    }
  `,
})
export class DetailField {
  private readonly app = inject(ApplicationRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');

  readonly value = model('');
  readonly open = model(false);
  readonly options = input<string[]>([]);
  /** The review cards move their parts themselves (D-56) */
  readonly smooth = input(true);
  readonly typing = output<boolean>();
  readonly entered = output<HTMLInputElement>();

  protected readonly shown = computed(() => this.open() || !!this.value());

  constructor() {
    smoothRoom(() => {
      this.shown();
      this.options();
      return this.smooth();
    }, '.df-box');
    // On a review card the room around it is made by slideCards; here one only fades into the other
    effect(() => {
      this.shown();
      if (!untracked(this.smooth)) untracked(() => this.crossFade());
    });
  }

  private crossFade(): void {
    const old = this.host.firstElementChild as HTMLElement | null;
    if (!old || typeof old.animate !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const at = old.getBoundingClientRect();
    const left = at.left - this.host.getBoundingClientRect().left;
    afterNextRender(() => {
      if (old.isConnected) return;
      this.host.firstElementChild?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: 90, easing: 'cubic-bezier(.3,.1,.2,1)', fill: 'backwards' });
      fadeOut(this.host, old, { top: 0, left, width: at.width, height: at.height, scroll: 0 });
    }, { injector: this.injector });
  }

  /** With nothing to pick from, the field takes the focus inside the tap, so the iPhone opens its keyboard (D-58) */
  protected start(): void {
    this.open.set(true);
    this.app.tick();
    const field = this.field()?.nativeElement;
    if (!this.options().length) field?.focus();
    // not under the sheet's keypad (its height is the box's scroll-margin)
    field?.closest('.df-box')?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }

  /** The box stays while its text is being rubbed out */
  protected write(value: string): void {
    this.open.set(true);
    this.value.set(value);
  }

  protected clear(): void {
    dropKeyboard();
    this.value.set('');
    this.open.set(false);
  }
}
