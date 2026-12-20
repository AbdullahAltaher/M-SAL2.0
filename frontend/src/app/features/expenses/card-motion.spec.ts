import { ApplicationRef, Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { slideCards } from './card-motion';

describe('Opening something inside a card (D-56)', () => {
  const original = Element.prototype.animate;
  let moves: { el: Element; from: Keyframe; pseudo?: string | null }[] = [];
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
      moves.push({ el: this, from: f[0], pseudo: t.pseudoElement });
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
    expect(from('card1', '::before')?.['transform']).toBe(`scaleY(${112 / 152})`);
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
    const ghost = list.querySelector<HTMLElement>('.pc-out')!;
    expect(ghost.parentElement?.id).toBe('card1');
    expect(ghost.style.top).toBe('56px');
    expect(ghost.inert).toBe(true);
    expect(from('name1')).toEqual({ transform: 'translateY(40px)' });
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
