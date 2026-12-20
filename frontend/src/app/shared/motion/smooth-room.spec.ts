import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { smoothRoom } from './smooth-room';

@Component({
  template: `
    <p id="top">فوق</p>
    <ul>@for (x of list(); track x) {<li [id]="x">{{ x }}</li>}</ul>
    <p id="under">تحت</p>
    <input id="field" [value]="list().length">
  `,
})
class Box {
  readonly list = signal(['a', 'b']);
  readonly quiet = signal(false);

  constructor() {
    smoothRoom(() => {
      this.list();
      return !this.quiet();
    }, 'ul');
  }
}

describe('Making room calmly (D-57)', () => {
  const originals = { animate: Element.prototype.animate, rect: Element.prototype.getBoundingClientRect };
  let moves: { el: Element; from: Keyframe }[] = [];
  /** Heights of boxes on their way, as the browser would show them */
  let held: Map<Element, number>;

  beforeEach(() => {
    moves = [];
    held = new Map();
    Element.prototype.animate = function (this: Element, f: Keyframe[]) {
      moves.push({ el: this, from: f[0] });
      if (f[0]['height']) held.set(this, parseFloat(String(f[0]['height'])));
      return { cancel: () => held.delete(this), finished: new Promise(() => undefined) } as unknown as Animation;
    } as typeof originals.animate;
    // every line is 40px, and a list is as high as its lines
    const height = (el: Element): number => held.get(el) ?? (el.matches('ul, app-root, div, ng-component') || el.querySelector('ul')
      ? [...el.children].filter((c) => !c.classList.contains('x-out')).reduce((s, c) => s + height(c), 0) : 40);
    const top = (el: Element): number => {
      if (!el.parentElement || !el.parentElement.matches('ul, #box')) return 0;
      let y = top(el.parentElement);
      for (const c of el.parentElement.children) {
        if (c === el) break;
        if (!c.classList.contains('x-out')) y += height(c);
      }
      return y;
    };
    Element.prototype.getBoundingClientRect = function (this: Element) {
      return new DOMRect(0, top(this), 300, height(this));
    };
  });
  afterEach(() => Object.assign(Element.prototype, { animate: originals.animate, getBoundingClientRect: originals.rect }));

  const open = async () => {
    const fixture = TestBed.createComponent(Box);
    (fixture.nativeElement as HTMLElement).id = 'box';
    document.body.appendChild(fixture.nativeElement);
    await fixture.whenStable();
    return fixture;
  };
  const of = (sel: string) => moves.filter((m) => m.el.matches(sel)).map((m) => m.from);

  it('does nothing when it first shows', async () => {
    await open();
    expect(moves).toEqual([]);
  });

  it('grows the list from its old height, fades the new line in, and leaves the rest to follow', async () => {
    const f = await open();
    f.componentInstance.list.set(['a', 'b', 'c']);
    await f.whenStable();
    expect(of('#c')).toEqual([{ opacity: 0 }]);
    expect(of('ul')).toEqual([{ height: '80px', minHeight: '0' }]);
    // the list's own growth carries what is under it: sliding it too would move it twice
    expect(of('#under')).toEqual([]);
    expect(of('#a, #b, #top')).toEqual([]);
  });

  it('slides the lines that close up, and fades a picture of the one that went', async () => {
    const f = await open();
    f.componentInstance.list.set(['b']);
    await f.whenStable();
    expect(of('#b')).toEqual([{ transform: 'translate(0px,40px)' }]);
    const ghost = (f.nativeElement as HTMLElement).querySelector<HTMLElement>('.x-out')!;
    expect(ghost.textContent).toBe('a');
    expect(ghost.inert).toBe(true);
    expect(ghost.id).toBe('');
    expect(of('.x-out')).toEqual([{ opacity: 1 }]);
  });

  it('slides two lines that change places past each other', async () => {
    const f = await open();
    f.componentInstance.list.set(['b', 'a']);
    await f.whenStable();
    expect(of('#a')).toEqual([{ transform: 'translate(0px,-40px)' }]);
    expect(of('#b')).toEqual([{ transform: 'translate(0px,40px)' }]);
    expect(of('ul')).toEqual([]);
  });

  it('leaves a change alone when it is told to', async () => {
    const f = await open();
    f.componentInstance.quiet.set(true);
    f.componentInstance.list.set(['a']);
    await f.whenStable();
    expect(moves).toEqual([]);
  });
});
