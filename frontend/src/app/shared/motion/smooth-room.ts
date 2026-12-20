import { ElementRef, Injector, afterNextRender, effect, inject, untracked } from '@angular/core';

/** The app's calm pace (D-49): the same curves as tokens.scss "--ease-go", "--ease-out" and "--ease-fade" */
const ROOM_MS = 440;
const ROOM_EASE = 'cubic-bezier(.45,.05,.15,1)';
const IN_EASE = 'cubic-bezier(.3,.1,.2,1)';
const OUT_EASE = 'cubic-bezier(.4,0,.2,1)';
/** What is new shows once most of its room is there; in the place of something that goes, at once */
const SHOW_AFTER_MS = 150;
const SWAP_AFTER_MS = 50;

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface Place { top: number; left: number; width: number; height: number; scroll: number }
interface Box { height: number; kids: Map<HTMLElement, Place> }

const running = new WeakMap<Element, Animation>();

const kidsOf = (box: Element) => ([...box.children] as HTMLElement[]).filter((k) => !k.classList.contains('x-out'));

/** A box's height and its children's places in it, as they are seen now, also halfway through a move */
function measure(box: HTMLElement): Box {
  const at = box.getBoundingClientRect();
  return {
    height: at.height,
    kids: new Map(kidsOf(box).map((k) => {
      const r = k.getBoundingClientRect();
      return [k, { top: r.top - at.top, left: r.left - at.left, width: r.width, height: r.height, scroll: k.scrollLeft }];
    })),
  };
}

/**
 * What appears, disappears or changes size in a component makes room calmly, instead of everything
 * after it jumping in one frame (DESIGN.md D-57). Call it in the constructor: {@code track} reads
 * the signals that change what is shown (return false for a change to leave alone), and
 * {@code inner} selects the boxes inside the component whose own children come and go.
 * <p>
 * Each box goes from its old height to its new one, so whatever is around it follows; inside it
 * the children slide from where they were, new ones fade in and old ones fade out in place.
 * It runs before the component is drawn again, so the old places are still there to be measured.
 * <p>
 * Nothing moves when the component was empty before (its first content), unless {@code fill}.
 */
export function smoothRoom(track: () => unknown, inner = '', fill = false): void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const injector = inject(Injector);
  let first = true;
  let waiting = false;
  effect(() => {
    const go = track() !== false;
    if (first) {
      first = false;
      return;
    }
    if (!go || waiting || typeof host.animate !== 'function' || still()) return;
    untracked(() => {
      const boxes = () => [host, ...(inner ? host.querySelectorAll<HTMLElement>(inner) : [])];
      const old = new Map(boxes().map((b) => [b, measure(b)]));
      if (!fill && !old.get(host)?.kids.size) return;
      waiting = true;
      afterNextRender(() => {
        waiting = false;
        settle(boxes().filter((b) => old.has(b)), old);
      }, { injector });
    });
  });
}

function settle(boxes: HTMLElement[], old: Map<HTMLElement, Box>): void {
  for (const box of boxes) for (const el of [box, ...kidsOf(box)]) running.get(el)?.cancel();
  // where every box ends, before any of them starts to move
  const to = new Map(boxes.map((b) => [b, b.getBoundingClientRect().height]));
  // The innermost first: once it is back at its old height, the boxes around it are measured as
  // they are seen, and only what its own growth does not move still needs to slide
  for (const box of boxes.reverse()) {
    const was = old.get(box)!;
    const now = measure(box);
    const gone = [...was.kids].filter(([k, at]) => !k.isConnected && at.width && at.height);
    for (const [kid, at] of now.kids) {
      const before = was.kids.get(kid);
      if (before) slide(kid, before.left - at.left, before.top - at.top);
      else {
        kid.animate([{ opacity: 0 }, { opacity: 1 }],
          { duration: ROOM_MS - 140, delay: gone.length ? SWAP_AFTER_MS : SHOW_AFTER_MS, easing: IN_EASE, fill: 'backwards' });
      }
    }
    for (const [kid, at] of gone) fadeOut(box, kid, at);
    const end = to.get(box)!;
    // a folding part (Collapse) is already changing this height by itself
    if (Math.abs(was.height - end) < 0.5 || box.closest('.g-col.anim') || box.querySelector('.g-col.anim')) continue;
    running.set(box, box.animate([{ height: was.height + 'px', minHeight: '0' }, { height: end + 'px', minHeight: '0' }],
      { duration: ROOM_MS, easing: ROOM_EASE }));
  }
}

function slide(el: HTMLElement, dx: number, dy: number): void {
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
  running.set(el, el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: ROOM_MS, easing: ROOM_EASE }));
}

/** A picture of what went, in its old place in the box, which fades and cannot be touched */
export function fadeOut(box: HTMLElement, kid: HTMLElement, at: Place, delay = 0, duration = 170): HTMLElement {
  const ghost = kid.cloneNode(true) as HTMLElement;
  ghost.classList.add('x-out');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  ghost.removeAttribute('id');
  const typed = kid.querySelectorAll('input');
  ghost.querySelectorAll('input').forEach((i, n) => (i.value = typed[n]?.value ?? ''));
  ghost.style.cssText += `;position:absolute;margin:0;top:0;left:0;right:auto;bottom:auto;width:${at.width}px;height:${at.height}px;pointer-events:none`;
  box.appendChild(ghost);
  ghost.scrollLeft = at.scroll;
  // wherever "0, 0" is counted from, the rest of the way to its place
  const zero = ghost.getBoundingClientRect();
  const here = box.getBoundingClientRect();
  ghost.style.top = here.top + at.top - zero.top + 'px';
  ghost.style.left = here.left + at.left - zero.left + 'px';
  ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration, delay, easing: OUT_EASE, fill: 'both' })
    .finished.catch(() => undefined).finally(() => ghost.remove());
  return ghost;
}
