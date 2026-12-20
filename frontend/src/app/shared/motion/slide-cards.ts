import { Injector, afterNextRender } from '@angular/core';

import { fadeOut } from './smooth-room';

/** The app's calm pace (D-49): the same curves as tokens.scss "--ease-go" and "--ease-out" */
const ROOM_MS = 460;
const ROOM = [0.45, 0.05, 0.15, 1] as const;
const ROOM_EASE = `cubic-bezier(${ROOM.join()})`;
const IN_EASE = 'cubic-bezier(.3,.1,.2,1)';
const IN_MS = 280;
const OUT_MS = 170;
/** In the place of something that closes, its room is already there */
const SWAP_AFTER_MS = 50;
/** A part dragged away is on its way out before the others close in (as an entry, D-47) */
const SWEEP_MS = 520;
const CLOSE_AFTER_MS = 130;

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const onScreen = (top: number, height: number) => top + height > -80 && top < window.innerHeight + 80;

interface Part { top: number; left: number; width: number; height: number; scroll: number }
interface Card { top: number; left: number; width: number; height: number; parts: Map<HTMLElement, Part> }

const waiting = new WeakSet<Element>();
const running = new WeakMap<Element, Animation>();
/** A card's back on its way: from one height to another */
const backs = new WeakMap<Element, { go: Animation; from: number; to: number }>();

const away = (el: Element) => el.classList.contains('x-out');
const cardsOf = (list: Element) => ([...list.children] as HTMLElement[]).filter((c) => !away(c));

/** When, in ms, a room that opens at the app's pace has gone this far (0 to 1) */
export function timeAt(progress: number): number {
  if (progress <= 0) return 0;
  if (progress >= 1) return ROOM_MS;
  const [x1, y1, x2, y2] = ROOM;
  const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 20; i++) {
    const mid = (low + high) / 2;
    if (at(y1, y2, mid) < progress) low = mid;
    else high = mid;
  }
  return at(x1, x2, low) * ROOM_MS;
}

/** Where a card and its parts are seen now, also halfway through a slide. Parts are measured from the card. */
function measure(card: HTMLElement, inside: string): Card {
  const at = card.getBoundingClientRect();
  const parts = new Map<HTMLElement, Part>();
  const all = inside ? card.querySelectorAll<HTMLElement>(inside) : (card.children as unknown as Iterable<HTMLElement>);
  for (const p of all) {
    // what is folded away is not there
    if (p.closest('.x-out') || p.closest('.g-col:not(.open)')) continue;
    const r = p.getBoundingClientRect();
    parts.set(p, { top: r.top - at.top, left: r.left - at.left, width: r.width, height: r.height, scroll: p.scrollLeft });
  }
  const back = backs.get(card);
  const progress = back?.go.playState === 'running' ? back.go.effect?.getComputedTiming().progress : null;
  const height = back && typeof progress === 'number' ? back.from + (back.to - back.from) * progress : at.height;
  return { top: at.top, left: at.left, width: at.width, height, parts };
}

function slide(el: HTMLElement, dy: number, delay = 0): void {
  running.get(el)?.cancel();
  if (Math.abs(dy) < 0.5) return;
  running.set(el, el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }],
    { duration: ROOM_MS, delay, easing: ROOM_EASE, fill: 'backwards' }));
}

/**
 * Something opens or closes inside a card of a list: the review page's categories and days, a group
 * of the budget and its items (DESIGN.md D-56, D-58). Call it just before the change. The card takes
 * its new size in one step, and what is seen goes there by transform and opacity: the parts under
 * the change and the cards below slide, and each part that opens fades in as its place is
 * uncovered, or fades out just before it is covered. So nothing is cut, no card stands empty, and
 * the phone lays the page out once instead of on every frame. Only the card's back (its ::before,
 * an empty layer) changes its size on the way. Several cards changing together are one movement.
 *
 * @param inside the parts of a card, when they are not simply its children. Parts in a folded
 *               ".g-col" count as not there
 */
export function slideCards(list: HTMLElement, injector: Injector, inside = ''): void {
  if (waiting.has(list) || typeof list.animate !== 'function' || still()) return;
  const old = new Map(cardsOf(list).map((c) => [c, measure(c, inside)]));
  const frame = list.getBoundingClientRect();
  waiting.add(list);
  afterNextRender(() => {
    waiting.delete(list);
    for (const [card, was] of old) for (const el of [card, ...was.parts.keys()]) running.get(el)?.cancel();
    for (const [card, was] of old) {
      if (!was.height || !onScreen(was.top, was.height)) continue;
      if (!card.isConnected) fadeOut(list, card, { ...was, top: was.top - frame.top, left: was.left - frame.left, scroll: 0 });
    }
    const delay = [...old.values()].some((c) => [...c.parts.keys()].some((p) => !p.isConnected && p.dataset['swept'])) ? CLOSE_AFTER_MS : 0;
    for (const card of cardsOf(list)) {
      const was = old.get(card);
      if (!was) {
        card.animate([{ opacity: 0 }, { opacity: 1 }], { duration: IN_MS, delay: SWAP_AFTER_MS * 2, easing: IN_EASE, fill: 'backwards' });
        continue;
      }
      backs.get(card)?.go.cancel();
      backs.delete(card);
      const now = measure(card, inside);
      if (!was.height || !now.height || !(onScreen(was.top, was.height) || onScreen(now.top, now.height))) continue;
      slide(card, was.top - now.top, delay);
      settle(card, was, now, delay);
    }
  }, { injector });
}

function settle(card: HTMLElement, was: Card, now: Card, wait: number): void {
  const gone = [...was.parts].filter(([p, at]) => !now.parts.has(p) && at.height);
  const come = [...now.parts].filter(([p, at]) => !was.parts.has(p) && at.height);
  for (const [part, at] of now.parts) {
    const before = was.parts.get(part);
    if (before) slide(part, before.top - at.top, wait);
  }
  const room = now.height - was.height;
  /** How far the moving edge has gone when most of a part is clear of it */
  const clear = (at: Part, first: number) => (at.top - first + at.height * 0.6) / Math.abs(room);
  if (come.length) {
    const first = Math.min(...come.map(([, at]) => at.top));
    for (const [part, at] of come) {
      if ('back' in part.dataset) {
        part.querySelector('[data-front]')?.animate([{ transform: `translateX(${at.width + 24}px)` }, { transform: 'none' }], { duration: SWEEP_MS, easing: ROOM_EASE });
        continue;
      }
      const delay = gone.length || room <= 0 ? SWAP_AFTER_MS : timeAt(clear(at, first));
      part.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }],
        { duration: IN_MS, delay, easing: IN_EASE, fill: 'backwards' });
    }
  }
  if (gone.length) {
    const first = Math.min(...gone.map(([, at]) => at.top));
    for (const [part, at] of gone) {
      if (part.dataset['swept']) {
        sweep(card, part, at);
        continue;
      }
      const covered = come.length || room >= 0 ? 0 : timeAt(1 - clear(at, first));
      // what is covered first has little time to go
      const time = Math.min(OUT_MS, Math.max(70, come.length || room >= 0 ? OUT_MS : covered));
      fadeOut(card, part, at, Math.max(0, covered - time), time);
    }
  }
  if (Math.abs(room) >= 0.5) {
    // "bottom" of an empty layer: its corners and its edge stay right at any size
    const edge = -card.clientTop;
    backs.set(card, {
      go: card.animate([{ bottom: room + edge + 'px' }, { bottom: edge + 'px' }],
        { duration: ROOM_MS, delay: wait, easing: ROOM_EASE, fill: 'backwards', pseudoElement: '::before' }),
      from: was.height, to: now.height,
    });
  }
}

/**
 * A part dragged to the right goes on that way while the red behind it fills its place, then folds
 * at the pace of the parts coming up. Its front is marked "data-front", and the red "data-red".
 */
function sweep(card: HTMLElement, part: HTMLElement, at: Part): void {
  const x = parseFloat(part.style.getPropertyValue('--sx')) || 0;
  const ghost = fadeOut(card, part, at, CLOSE_AFTER_MS + 170, 260);
  ghost.classList.remove('dragging');
  ghost.classList.add('armed');
  const on: KeyframeAnimationOptions = { duration: SWEEP_MS, easing: IN_EASE, fill: 'forwards' };
  ghost.querySelector('[data-front]')?.animate([{ transform: `translateX(${x}px)` }, { transform: `translateX(${at.width + 24}px)` }], on);
  ghost.querySelector('[data-red]')?.animate([{ transform: `translateX(${x - at.width - 6}px)` }, { transform: 'none' }], { ...on, duration: SWEEP_MS * 0.8 });
  ghost.animate([{ clipPath: 'inset(0)' }, { clipPath: 'inset(0 0 100% 0)' }], { duration: ROOM_MS, delay: CLOSE_AFTER_MS, easing: ROOM_EASE, fill: 'both' });
}
