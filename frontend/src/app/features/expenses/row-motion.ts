import { DestroyRef, ElementRef, Injector, afterNextRender, inject } from '@angular/core';

import { ExpensesStore } from './expenses-store';

/**
 * What moves when a row joins or leaves a list: the rows, the days' headings, and what is under
 * them; and on the home screen its cards, when a bar above them or the days strip comes or goes
 */
const MOVING = 'li.x-row, .x-dayhead, .g-daystack > .g-none, .g-salary, .g-pending, .bd-bar, app-day-strip, app-home-view > .g-hero, app-home-view > .g-acctrow, app-home-view > .g-daily';
/** The app's calm pace (D-49, D-52): the same curves as tokens.scss "--ease-go" and "--ease-out" */
const GLIDE_MS = 640;
const GLIDE_EASE = 'cubic-bezier(.45,.05,.15,1)';
const IN_EASE = 'cubic-bezier(.3,.1,.2,1)';
/** A deleted row is on its way out before the others close in */
const CLOSE_AFTER_MS = 140;
/** A row that joins between others shows once they have moved off its place */
const SHOW_AFTER_MS = 230;

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const canAnimate = (el: Element) => typeof el.animate === 'function' && !still();
const onScreen = (top: number, height: number) => top + height > -80 && top < window.innerHeight + 80;

/**
 * The rows make room for a copy, and close up after a delete or an undo, by sliding (D-46, D-47):
 * called by a view that lists entries, which may also call what it returns before its own changes.
 * The old places are measured just before the list changes, and each row slides from there by
 * transform only. A row already on its way goes on from where it is.
 */
export function glideRows(): () => void {
  const root = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const store = inject(ExpensesStore);
  const injector = inject(Injector);
  const running = new WeakMap<Element, Animation>();

  const beforeShift = () => {
    if (!canAnimate(root)) return;
    const old = new Map([...root.querySelectorAll<HTMLElement>(MOVING)].map((el) => [el, el.getBoundingClientRect()]));
    const strip = root.querySelector('.ds')?.scrollLeft ?? 0;
    afterNextRender(() => {
      // first: while it is at the old card's height, what is under it is measured where it is seen
      const daily = turnDaily(root, old);
      let moved = false;
      let left = false;
      const delay = [...old.keys()].some((el) => !el.isConnected && el.dataset['swept']) ? CLOSE_AFTER_MS : 0;
      for (const [el, was] of old) {
        if (!el.isConnected) {
          if (!el.dataset['swept'] && onScreen(was.top, was.height)) {
            left = true;
            if (!daily || !el.matches('.g-daily')) fadeAway(root, el, was, strip);
          }
          continue;
        }
        running.get(el)?.cancel();
        const now = el.getBoundingClientRect();
        const dy = was.top - now.top;
        if (Math.abs(dy) < 1 || !(onScreen(was.top, was.height) || onScreen(now.top, now.height))) continue;
        moved = true;
        running.set(el, el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: GLIDE_MS, easing: GLIDE_EASE, delay, fill: 'backwards' }));
      }
      root.querySelectorAll<HTMLElement>(MOVING).forEach((el) => {
        // in the place of something that fades, it comes as that goes
        if (!old.has(el) && el !== daily) arrive(el, left ? 60 : moved ? SHOW_AFTER_MS : 0);
      });
    }, { injector });
  };
  /** A row that was not there: back by "undo" it slides in the way it left, any other fades in */
  const arrive = (el: HTMLElement, delay: number) => {
    const key = el.dataset['key'];
    const at = el.getBoundingClientRect();
    if (key && store.cameBack.delete(key)) {
      el.querySelector('.x-front')?.animate([{ transform: `translateX(${at.width + 16}px)` }, { transform: 'none' }], { duration: GLIDE_MS, easing: GLIDE_EASE });
    } else if (!key || !(store.isCopying(key) || el.classList.contains('fresh'))) {
      el.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 440, delay, easing: IN_EASE, fill: 'backwards' });
    }
  };
  store.beforeShift.add(beforeShift);
  inject(DestroyRef).onDestroy(() => store.beforeShift.delete(beforeShift));
  return beforeShift;
}

const DAILY = 'app-home-view > .g-daily';

/**
 * Another day's card in the place of "تقدر تصرف", or back (D-57): the glass stays and goes to the
 * new height, and only what is written on it changes, so the wallet behind it is never uncovered.
 */
function turnDaily(root: HTMLElement, old: Map<HTMLElement, DOMRect>): HTMLElement | null {
  const gone = [...old].find(([el]) => !el.isConnected && el.matches('.g-daily'));
  const card = [...root.querySelectorAll<HTMLElement>(DAILY)].find((el) => !old.has(el));
  if (!gone || !card) return null;
  const [was, at] = gone;
  const ghost = layer(root, at);
  const words = was.cloneNode(true) as HTMLElement;
  words.style.cssText += ';background:none;border-color:transparent;box-shadow:none;-webkit-backdrop-filter:none;backdrop-filter:none';
  ghost.appendChild(words);
  ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 190, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' })
    .finished.catch(() => undefined).finally(() => ghost.remove());
  for (const part of card.children) {
    part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: 130, easing: IN_EASE, fill: 'backwards' });
  }
  card.animate([{ height: at.height + 'px', minHeight: '0' }, { height: card.offsetHeight + 'px', minHeight: '0' }],
    { duration: 440, easing: GLIDE_EASE });
  return card;
}

/** A layer over the rows and under the header and the bottom bar, at a place on the screen */
function layer(near: Element, at: DOMRect): HTMLElement {
  const el = document.createElement('div');
  el.className = 'x-ghost';
  el.setAttribute('aria-hidden', 'true');
  el.inert = true;
  el.style.cssText = `left:${at.left}px;top:${at.top}px;width:${at.width}px;height:${at.height}px`;
  (near.closest('.view') ?? document.body).appendChild(el);
  return el;
}

/** A row that left the list (the fifth on the home screen, an undone copy), or a day's heading, fades where it was */
function fadeAway(near: Element, row: HTMLElement, at: DOMRect, strip = 0): void {
  const ghost = layer(near, at);
  ghost.appendChild(row.querySelector('.x-front')?.cloneNode(true) ?? row.cloneNode(true));
  // the days strip stays at the days it was showing
  const days = ghost.querySelector('.ds');
  if (days) days.scrollLeft = strip;
  ghost.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.97)' }], { duration: 280, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' })
    .finished.catch(() => undefined).finally(() => ghost.remove());
}

/**
 * Sweeps a deleted row off the way it was dragged (D-47). Call it before the list changes: what is
 * seen is a picture of the row over the list, its card leaving to the right while the red under it
 * closes at the pace of the rows coming up.
 */
export function sweepAway(row: HTMLElement, front: HTMLElement): void {
  if (!canAnimate(row)) return;
  row.dataset['swept'] = '1';
  const at = row.getBoundingClientRect();
  const x = new DOMMatrix(getComputedStyle(front).transform).m41;
  const ghost = layer(row, at);
  const bar = row.cloneNode(true) as HTMLElement;
  bar.classList.remove('dragging', 'fresh', 'landed');
  bar.classList.add('armed');
  bar.dataset['swipe'] = 'del';
  delete bar.dataset['key'];
  ghost.appendChild(bar);
  bar.querySelector<HTMLElement>('.x-front')?.animate(
    [{ transform: `translateX(${x}px)` }, { transform: `translateX(${at.width + 16}px)` }],
    { duration: 560, easing: IN_EASE, fill: 'forwards' });
  // the red fades while it folds, so no line of it crosses the heading coming up
  bar.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, delay: CLOSE_AFTER_MS + 100, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
  bar.animate([{ clipPath: 'inset(0 0 0 0 round 18px)' }, { clipPath: 'inset(0 0 100% 0 round 18px)' }],
    { duration: GLIDE_MS, easing: GLIDE_EASE, delay: CLOSE_AFTER_MS, fill: 'both' }).finished.catch(() => undefined).finally(() => ghost.remove());
}

/**
 * Peels a copy off a row at the place the finger left it (D-46). Call it before the list changes,
 * and the returned function with the copy's key right after: once the new row is in the list, the
 * copy flies to it in a soft curve, a little raised, and becomes it. With the new row out of sight
 * (the page is scrolled, or another cycle is on screen), it rises and fades instead.
 */
export function peelCopy(front: HTMLElement, injector: Injector): (key: string) => void {
  if (!canAnimate(front)) return () => undefined;
  const from = front.getBoundingClientRect();
  const near = front.closest('.view') ?? document.body;
  const ghost = layer(front, from);
  const card = front.cloneNode(true) as HTMLElement;
  card.style.transform = 'none';
  ghost.appendChild(card);

  return (key) => afterNextRender(() => {
    const row = near.querySelector<HTMLElement>(`li.x-row[data-key="${key}"]`);
    const to = row?.getBoundingClientRect();
    const roof = document.querySelector('header.top')?.getBoundingClientRect().bottom ?? 0;
    const done = () => ghost.remove();
    if (!row || !to || to.bottom < Math.max(0, roof) || to.top > window.innerHeight) {
      ghost.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-64px) scale(.96)' }],
        { duration: 560, easing: IN_EASE, fill: 'forwards' }).finished.catch(() => undefined).finally(done);
      return;
    }
    const dy = to.top - from.top;
    const duration = Math.min(950, 720 + Math.abs(dy) * 0.4);
    // Sideways settles first and the climb takes longer: together a curve, not a straight line
    ghost.animate([{ transform: 'none' }, { transform: `translateY(${dy}px)` }], { duration, easing: GLIDE_EASE, fill: 'forwards' });
    card.animate([{ translate: '0 0' }, { translate: `${to.left - from.left}px 0` }],
      { duration: duration * 0.85, easing: IN_EASE, fill: 'forwards' });
    card.animate([{ scale: '1' }, { scale: '1.035', offset: 0.35 }, { scale: '1' }], { duration, easing: 'ease-in-out' });
    // the copy turns into the real row (its day now says "اليوم"), which answers with a soft glow
    ghost.animate([{ opacity: 1 }, { opacity: 0 }], { delay: duration - 100, duration: 240, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' })
      .finished.catch(() => undefined).finally(done);
    row.animate([{ opacity: 0 }, { opacity: 0 }], { duration: duration - 100 });
    row.classList.add('landed');
    row.style.setProperty('--land', duration - 120 + 'ms');
    setTimeout(() => row.classList.remove('landed'), duration + 1200);
  }, { injector });
}
