import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Api } from '../../core/api/api';
import { Home } from '../../core/api/models';
import { BudgetsStore } from '../../core/data/budgets-store';
import { Gratitude } from '../gratitude/gratitude';
import { flyCoin, untilCoinLands } from './coin-flight';
import { ExpensesStore } from './expenses-store';

const at = (left: number, top: number, width: number, height: number) =>
  ({ getBoundingClientRect: () => ({ left, top, width, height, right: left + width, bottom: top + height }) }) as unknown as Element;

describe('The coin (DESIGN.md D-10, D-49)', () => {
  let frames: Keyframe[] = [];
  let timing: KeyframeAnimationOptions = {};
  const original = Element.prototype.animate;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    Element.prototype.animate = function (f: Keyframe[], t: KeyframeAnimationOptions) {
      frames = f;
      timing = t;
      return { finished: new Promise(() => undefined) } as unknown as Animation;
    } as typeof original;
  });
  afterEach(() => {
    vi.advanceTimersByTime(5000);
    vi.useRealTimers();
    Element.prototype.animate = original;
    document.querySelectorAll('.coin-flight').forEach((c) => c.remove());
  });

  it('goes in one round curve, without a corner or a sudden step', () => {
    expect(flyCoin(at(150, 700, 60, 60), at(12, 250, 350, 250))).toBe(true);
    const points = frames.map((f) => /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(String(f['transform']))!.slice(1).map(Number));
    const steps = points.slice(1).map((p, i) => [p[0] - points[i][0], p[1] - points[i][1]]);
    const speed = steps.map(([x, y]) => Math.hypot(x, y));
    // it starts and lands at rest, and never gains more than a little from one frame to the next
    expect(speed[0]).toBeLessThan(2);
    for (let i = 1; i < speed.length; i++) expect(Math.abs(speed[i] - speed[i - 1])).toBeLessThan(5);
    expect(Number(timing.duration)).toBeGreaterThanOrEqual(1050);
  });

  it('does not fly without a place to land', () => {
    expect(flyCoin(at(150, 700, 60, 60), null)).toBe(false);
  });

  it('changes the numbers as it lands, not while it is in the air', async () => {
    const home = { today: '2026-11-11', account: { id: 'a1' }, selected: { key: 'cy1', cycle: null, summary: null }, recent: [], pendingCount: 0, pendingTotal: 0 } as unknown as Home;
    TestBed.configureTestingModule({
      providers: [
        { provide: BudgetsStore, useValue: { currentId: signal('b1') } },
        { provide: Gratitude, useValue: {} },
        { provide: Api, useValue: { home: async () => home, stats: async () => null } },
      ],
    });
    const store = TestBed.inject(ExpensesStore);
    store.accountId.set('a1');
    flyCoin(at(150, 700, 60, 60), at(12, 250, 350, 250), 240);
    const lands = untilCoinLands();
    expect(lands).toBeGreaterThan(900);

    void store.loadHome();
    await vi.advanceTimersByTimeAsync(lands - 50);
    expect(store.home()).toBeNull();
    await vi.advanceTimersByTimeAsync(100);
    expect(store.home()).toBe(home);

    // with no coin in the air, at once
    store.home.set(null);
    await store.loadHome();
    expect(store.home()).toBe(home);
  });
});
