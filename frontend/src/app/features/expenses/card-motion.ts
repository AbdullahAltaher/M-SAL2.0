import { Injector, afterNextRender } from '@angular/core';

/** The app's calm pace (D-49): the same curves as tokens.scss "--ease-go", "--ease-out" and "--ease-fade" */
const ROOM_MS = 460;
const ROOM_EASE = 'cubic-bezier(.45,.05,.15,1)';
const IN_EASE = 'cubic-bezier(.3,.1,.2,1)';
const FADE_EASE = 'cubic-bezier(.4,0,.2,1)';
/** What opens shows once most of its room is there, so nothing slides over it */
const SHOW_AFTER_MS = 170;
/** In the place of another that closes, its room is already there */
const SWAP_AFTER_MS = 50;

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const onScreen = (top: number, height: number) => top + height > -80 && top < window.innerHeight + 80;

interface Part { top: number; left: number; width: number; height: number; scroll: number }
interface Card { top: number; height: number; parts: Map<HTMLElement, Part> }

const waiting = new WeakSet<Element>();
const running = new WeakMap<Element, Animation>();

const partsOf = (card: Element) => ([...card.children] as HTMLElement[]).filter((p) => !p.classList.contains('pc-out'));

/** Where a card and its parts are seen now, also halfway through a slide. Parts are measured from the card. */
function measure(card: HTMLElement): Card {
  const at = card.getBoundingClientRect();
  const parts = new Map<HTMLElement, Part>();
  let end = 0;
  for (const p of partsOf(card)) {
    const r = p.getBoundingClientRect();
    parts.set(p, { top: r.top - at.top, left: r.left - at.left, width: r.width, height: r.height, scroll: p.scrollLeft });
    end = Math.max(end, r.bottom - at.top);
  }
  return { top: at.top, height: end + (parseFloat(getComputedStyle(card).paddingBottom) || 0), parts };
}

function slide(el: HTMLElement, dy: number): void {
  running.get(el)?.cancel();
  if (Math.abs(dy) < 0.5) return;
  running.set(el, el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: ROOM_MS, easing: ROOM_EASE }));
}

/**
 * Something opens or closes inside a card of a list (the review page's categories, days, message;
 * DESIGN.md D-56). Call it just before the change. The card takes its new size in one step, and what
 * is seen goes there by transform and opacity only: the parts under the change and the cards below
 * slide, the card's back (its ::before) stretches, what opens fades in whole, and what closes fades
 * where it was. Nothing is cut, and the phone lays the page out once instead of on every frame.
 * Several cards changing together are one movement.
 */
export function slideCards(list: HTMLElement, injector: Injector): void {
  if (waiting.has(list) || typeof list.animate !== 'function' || still()) return;
  const old = new Map(([...list.children] as HTMLElement[]).map((c) => [c, measure(c)]));
  waiting.add(list);
  afterNextRender(() => {
    waiting.delete(list);
    for (const [card, was] of old) {
      if (!card.isConnected) continue;
      for (const el of [card, ...was.parts.keys()]) running.get(el)?.cancel();
    }
    for (const [card, was] of old) {
      if (!card.isConnected || !was.height) continue;
      const now = measure(card);
      if (!now.height || !(onScreen(was.top, was.height) || onScreen(now.top, now.height))) continue;
      slide(card, was.top - now.top);
      const closed = [...was.parts].filter(([part]) => !part.isConnected);
      let changed = Math.abs(was.height - now.height) >= 0.5;
      for (const [part, at] of now.parts) {
        const before = was.parts.get(part);
        if (before) slide(part, before.top - at.top);
        else {
          changed = true;
          part.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }],
            { duration: ROOM_MS - 130, delay: closed.length ? SWAP_AFTER_MS : SHOW_AFTER_MS, easing: IN_EASE, fill: 'backwards' });
        }
      }
      for (const [part, at] of closed) fadeOut(card, part, at);
      if (changed) {
        card.animate([{ transform: `scaleY(${was.height / now.height})` }, { transform: 'none' }],
          { duration: ROOM_MS, easing: ROOM_EASE, pseudoElement: '::before' });
      }
    }
  }, { injector });
}

/** What closed fades quickly in its old place, before the parts coming up reach it */
function fadeOut(card: HTMLElement, part: HTMLElement, at: Part): void {
  const ghost = part.cloneNode(true) as HTMLElement;
  ghost.classList.add('pc-out');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  // "top" and "left" count from inside the card's border
  ghost.style.cssText = `margin:0;top:${at.top - card.clientTop}px;left:${at.left - card.clientLeft}px;width:${at.width}px;height:${at.height}px`;
  card.appendChild(ghost);
  ghost.scrollLeft = at.scroll;
  ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: FADE_EASE, fill: 'forwards' })
    .finished.catch(() => undefined).finally(() => ghost.remove());
}
