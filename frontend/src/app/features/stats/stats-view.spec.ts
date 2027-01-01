import { Day, Entry } from '../../core/api/models';
import { smoothPath } from '../../core/util/chart';
import { categoryDays, detailGroups, firstDays, splitLast, wasAt } from './stats-view';

const entry = (id: string, type: Entry['type'], amount: string, entryDate: string): Entry => ({
  id, type, amount, name: id, categoryId: 'food', entryDate, accountId: 'a1',
  createdAt: '', updatedAt: '', version: 0,
});
const day = (date: string, spent: string, entries: Entry[]): Day => ({ date, spent, extra: '0.00', entries });

describe('What a description was for (D-60)', () => {
  const bill = (id: string, name: string, amount: string, detail?: string): Entry => ({ ...entry(id, 'EXPENSE', amount, '2026-11-06'), name, detail });

  it('adds up each detail, then what had none, and leaves out names without details', () => {
    const groups = detailGroups([
      day('2026-11-06', '0', [bill('a', 'فواتير Apple', '9.10', 'Insta Plus'), bill('b', 'كهرباء', '120.00'), bill('c', 'فواتير Apple', '4.00', '')]),
      day('2026-10-06', '0', [bill('d', 'فواتير apple', '9.20', 'insta plus'), bill('e', 'فواتير Apple', '7.50', 'Snap Plus')]),
    ]);
    expect(groups).toEqual([{
      name: 'فواتير Apple', total: '29.80', rest: '4.00',
      parts: [{ name: 'Insta Plus', total: '18.30' }, { name: 'Snap Plus', total: '7.50' }],
    }]);
  });
});

describe("A category's expenses in the stats (D-39)", () => {
  it('lists the days newest first', () => {
    const days = categoryDays([
      day('2026-11-02', '20.00', [entry('a', 'EXPENSE', '20.00', '2026-11-02')]),
      day('2026-11-06', '45.00', [entry('b', 'EXPENSE', '30.00', '2026-11-06'), entry('c', 'EXPENSE', '15.00', '2026-11-06')]),
      day('2026-11-04', '10.00', [entry('d', 'EXPENSE', '10.00', '2026-11-04')]),
    ]);
    expect(days.map((d) => d.date)).toEqual(['2026-11-06', '2026-11-04', '2026-11-02']);
    expect(days[0].entries.map((e) => e.id)).toEqual(['b', 'c']);
  });

  it('shows expenses only: income leaves its day, and a day with income only is dropped', () => {
    const days = categoryDays([
      day('2026-11-06', '30.00', [entry('a', 'EXPENSE', '30.00', '2026-11-06'), entry('i', 'INCOME', '100.00', '2026-11-06')]),
      day('2026-11-05', '0.00', [entry('j', 'INCOME', '50.00', '2026-11-05')]),
    ]);
    expect(days.map((d) => d.date)).toEqual(['2026-11-06']);
    expect(days[0].entries.map((e) => e.id)).toEqual(['a']);
    expect(days[0].spent).toBe('30.00');
  });

  it('nothing when the category has no expenses', () => {
    expect(categoryDays([])).toEqual([]);
  });
});

describe('The comparison with the previous cycle (D-55)', () => {
  it('says how many days of each cycle are compared', () => {
    expect([1, 2, 3, 10, 11, 25].map(firstDays)).toEqual(['أول يوم', 'أول يومين', 'أول 3 أيام', 'أول 10 أيام', 'أول 11 يوم', 'أول 25 يوم']);
  });

  it('marks where the previous cycle was on the bar, never past its end, and not for a category it did not have', () => {
    expect(wasAt('520.00', '1600.00')).toBe(32.5);
    expect(wasAt('2000.00', '1600.00')).toBe(100);
    expect(wasAt('0.00', '1600.00')).toBeNull();
    expect(wasAt(null, '1600.00')).toBeNull();
    expect(wasAt(undefined, '1600.00')).toBeNull();
  });

  it('draws the way to the running cycle apart from the finished ones', () => {
    const pts: [number, number][] = [[272, 40], [150, 60], [28, 90]];
    const path = smoothPath(pts, 38, 126);
    const [done, soFar] = splitLast(path, pts[1]);
    expect(done.endsWith('150 60')).toBe(true);
    expect(soFar.startsWith('M150 60 C')).toBe(true);
    expect(soFar.endsWith('28 90')).toBe(true);
  });
});
