import { ApplicationRef, Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { slideCards, timeAt } from './slide-cards';

describe('Opening something inside a card (D-56, D-58)', () => {
  const original = Element.prototype.animate;
  let moves: { el: Element; from: Keyframe; pseudo?: string | null; delay: number; duration: number }[] = [];
  let list: HTMLElement;

  /** Each card is 16px of padding around 40px parts, one under the other */
  const layOut = () => {
    let y = 100;
    for (const card of [...list.children] as HTMLElement[]) {
      const top = y;
      for (const part of [...card.children] as HTMLElement[]) {
        const at = y + 16;
        part.getBoundingClientRect = () => new DOMRect(0, at, 300, 40);
        y += 40;
      }
      y += 32;
      const height = y - top;
      card.getBoundingClientRect = () => new DOMRect(0, top, 300, height);
    }
  };
  const part = (name: string) => {
    const el = document.createElement('div');
    el.id = name;
    return el;
  };
  const render = async () => {
    layOut();
    TestBed.inject(ApplicationRef).tick();
    await new Promise((r) => setTimeout(r));
  };
  const from = (id: string, pseudo?: string) => moves.find((m) => m.el.id === id && (m.pseudo ?? undefined) === pseudo)?.from;

  beforeEach(() => {
    moves = [];
    Element.prototype.animate = function (this: Element, f: Keyframe[], t: KeyframeAnimationOptions) {
      moves.push({ el: this, from: f[0], pseudo: t.pseudoElement, delay: Number(t.delay ?? 0), duration: Number(t.duration) });
      return { cancel: () => undefined, finished: new Promise(() => undefined) } as unknown as Animation;
    } as typeof original;
    list = document.createElement('div');
    for (const n of ['1', '2']) {
      const card = part('card' + n);
      card.style.padding = '16px';
      card.append(part('head' + n), part('name' + n));
      list.append(card);
    }
    document.body.append(list);
    layOut();
  });
  afterEach(() => {
    list.remove();
    Element.prototype.animate = original;
  });

  it('slides what is under it and the cards below, stretches the back, and fades it in whole', async () => {
    slideCards(list, TestBed.inject(Injector));
    list.querySelector('#head1')!.after(part('days'));
    await render();
    expect(from('name1')).toEqual({ transform: 'translateY(-40px)' });
    expect(from('card2')).toEqual({ transform: 'translateY(-40px)' });
    expect(from('days')).toMatchObject({ opacity: 0 });
    // its back starts 40px short of its new end
    expect(from('card1', '::before')).toEqual({ bottom: '40px' });
    // what did not move is left alone
    for (const id of ['head1', 'card1', 'head2', 'name2']) expect(from(id)).toBeUndefined();
  });

  it('fades what closed where it was, and it can no longer be touched', async () => {
    const days = part('days');
    list.querySelector('#head1')!.after(days);
    layOut();
    slideCards(list, TestBed.inject(Injector));
    days.remove();
    await render();
    const ghost = list.querySelector<HTMLElement>('.x-out')!;
    expect(ghost.parentElement?.id).toBe('card1');
    expect(ghost.style.top).toBe('156px');
    expect(ghost.inert).toBe(true);
    expect(from('name1')).toEqual({ transform: 'translateY(40px)' });
  });

  it('knows when the edge of a room that opens is at a place, at the app\'s pace', () => {
    expect(timeAt(0)).toBe(0);
    expect(timeAt(1)).toBe(460);
    const way = [0.1, 0.3, 0.5, 0.7, 0.9].map(timeAt);
    expect(way).toEqual([...way].sort((a, b) => a - b));
    expect(way[2]).toBeGreaterThan(120);
    expect(way[2]).toBeLessThan(200);
  });

  /** A group of the budget: its head, and three items that fold */
  const group = () => {
    const body = part('body');
    body.className = 'g-col';
    list.querySelector('#card1')!.replaceChildren(Object.assign(part('head'), { className: 'p' }), body);
    const rows = ['r1', 'r2', 'r3'].map((id, i) => {
      const row = Object.assign(part(id), { className: 'p' });
      row.getBoundingClientRect = () => new DOMRect(0, 156 + i * 40, 300, 40);
      return row;
    });
    body.append(...rows);
    const card = list.querySelector<HTMLElement>('#card1')!;
    const size = (open: boolean) => {
      body.classList.toggle('open', open);
      card.getBoundingClientRect = () => new DOMRect(0, 100, 300, open ? 192 : 72);
      card.querySelector('#head')!.getBoundingClientRect = () => new DOMRect(0, 116, 300, 40);
    };
    return size;
  };

  it('shows each item of a group as its place is uncovered, the first one first', async () => {
    const size = group();
    size(false);
    slideCards(list, TestBed.inject(Injector), '.p');
    size(true);
    TestBed.inject(ApplicationRef).tick();
    await new Promise((r) => setTimeout(r));
    const rows = ['r1', 'r2', 'r3'].map((id) => moves.find((m) => m.el.id === id)!);
    expect(rows.every((m) => m.from['opacity'] === 0)).toBe(true);
    expect(rows[0].delay).toBeGreaterThan(0);
    expect(rows[0].delay).toBeLessThan(rows[1].delay);
    expect(rows[1].delay).toBeLessThan(rows[2].delay);
    expect(from('head')).toBeUndefined();
  });

  it('hides them before they are covered, the last one first, though they are still on the page', async () => {
    const size = group();
    size(true);
    slideCards(list, TestBed.inject(Injector), '.p');
    size(false);
    TestBed.inject(ApplicationRef).tick();
    await new Promise((r) => setTimeout(r));
    const ends = [...list.querySelectorAll('.x-out')].map((g) => moves.find((m) => m.el === g)!).map((m) => m.delay + m.duration);
    expect(ends).toHaveLength(3);
    expect(ends[0]).toBeGreaterThanOrEqual(ends[1]);
    expect(ends[1]).toBeGreaterThanOrEqual(ends[2]);
  });

  it('takes several cards changing together as one movement', async () => {
    slideCards(list, TestBed.inject(Injector));
    list.querySelector('#head1')!.after(part('a'));
    layOut();
    slideCards(list, TestBed.inject(Injector));
    list.querySelector('#head2')!.after(part('b'));
    await render();
    expect(moves.filter((m) => m.el.id === 'card2' && !m.pseudo)).toHaveLength(1);
    expect(from('card2')).toEqual({ transform: 'translateY(-40px)' });
    expect(from('name2')).toEqual({ transform: 'translateY(-40px)' });
  });
});
