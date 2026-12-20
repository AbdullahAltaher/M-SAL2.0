import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { SheetHost } from '../../shared/sheet/sheet-host';
import { Sheets } from '../../shared/sheet/sheets';
import { Keyboard, dropKeyboard, stuckGap } from './keyboard';

@Component({ template: '<input class="t" type="text">' })
class FieldSheet {}

/** The browser's visible part, as the iPhone reports it */
class FakeView extends EventTarget {
  height = 0;
  offsetTop = 0;
  scale = 1;
}

describe('the iPhone keyboard and the fixed parts (D-54)', () => {
  const root = document.documentElement;
  const real = window.visualViewport;
  let view: FakeView;
  let field: HTMLInputElement;

  const typeIn = (inputmode?: string) => {
    field = document.createElement('input');
    if (inputmode) field.setAttribute('inputmode', inputmode);
    document.body.appendChild(field);
    field.focus();
  };
  const scrollTo = (offsetTop: number) => {
    view.offsetTop = offsetTop;
    view.dispatchEvent(new Event('scroll'));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    view = new FakeView();
    view.height = Math.max(window.innerHeight, root.clientHeight);
    Object.defineProperty(window, 'visualViewport', { value: view, configurable: true });
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'x', component: FieldSheet }])] });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    field?.remove();
    Object.defineProperty(window, 'visualViewport', { value: real, configurable: true });
    vi.useRealTimers();
  });

  it('measures how far the bar went up, as in the owner\'s video: with the page, then no more than the keyboard', () => {
    const at = (offsetTop: number, visible = 874 - 338, scale = 1) => stuckGap({ layout: 874, visible, offsetTop, scale });
    expect(at(0)).toBe(0);
    expect(at(190)).toBe(190);
    expect(at(338)).toBe(338);
    expect(at(500)).toBe(338);
    expect(at(-20)).toBe(0);
    // nothing is missing, Safari's own bars, or the person zoomed in: left alone
    expect(at(60, 874)).toBe(0);
    expect(at(60, 874 - 80)).toBe(0);
    expect(at(200, 437, 2)).toBe(0);
  });

  it('moves the fixed parts back while a closed keyboard is still counted, and stops once it is not', () => {
    TestBed.inject(Keyboard);
    scrollTo(0);
    expect(root.classList).not.toContain('vv-stuck');
    const full = view.height;
    view.height = full - 338;
    scrollTo(150);
    expect(root.classList).toContain('vv-stuck');
    expect(root.style.getPropertyValue('--vv-gap')).toBe('150px');
    scrollTo(0);
    expect(root.classList).not.toContain('vv-stuck');
    scrollTo(200);
    view.height = full;
    view.dispatchEvent(new Event('resize'));
    expect(root.classList).not.toContain('vv-stuck');
    expect(root.style.getPropertyValue('--vv-gap')).toBe('');
  });

  it('leaves a keyboard that is open alone, and one that is closing', () => {
    TestBed.inject(Keyboard);
    typeIn();
    view.height -= 338;
    scrollTo(200);
    expect(root.classList).not.toContain('vv-stuck');
    field.blur();
    scrollTo(190);
    expect(root.classList).not.toContain('vv-stuck');
    // still counted long after it closed
    vi.advanceTimersByTime(800);
    expect(root.classList).toContain('vv-stuck');
  });

  it('does not take the amount field, with the app\'s own keypad, for a keyboard', () => {
    TestBed.inject(Keyboard);
    typeIn('none');
    view.height -= 338;
    scrollTo(200);
    expect(root.style.getPropertyValue('--vv-gap')).toBe('200px');
  });

  it('closes the keyboard, and leaves a button\'s focus', () => {
    typeIn();
    dropKeyboard();
    expect(document.activeElement).toBe(document.body);
    const button = document.body.appendChild(document.createElement('button'));
    button.focus();
    dropKeyboard();
    expect(document.activeElement).toBe(button);
    button.remove();
  });

  it('closes the keyboard before another page opens', async () => {
    vi.useRealTimers();
    TestBed.inject(Keyboard);
    typeIn();
    await TestBed.inject(Router).navigateByUrl('/x');
    expect(document.activeElement).not.toBe(field);
  });

  it('closes the keyboard as a sheet starts to go down, while its field is still on the page', async () => {
    vi.useRealTimers();
    const fixture = TestBed.createComponent(SheetHost);
    document.body.appendChild(fixture.nativeElement);
    const sheets = TestBed.inject(Sheets);
    void sheets.open(FieldSheet, 'نافذة');
    await fixture.whenStable();
    // the sheet takes the focus two frames after it opens
    await new Promise((r) => setTimeout(r, 80));
    const inside = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('.t')!;
    inside.focus();
    expect(document.activeElement).toBe(inside);
    sheets.close();
    await fixture.whenStable();
    expect(inside.isConnected).toBe(true);
    expect(document.activeElement).not.toBe(inside);
    fixture.nativeElement.remove();
  });
});
