import { diffTitle, fils, laterLabel, leftOf, money, settleLabel } from './bank-diff';

describe('bank difference (B-24)', () => {
  it('counts what is left exactly, as the owner showed: 12, then 9, then 5, then 0', () => {
    expect(leftOf('12.00', [])).toBe(1200);
    expect(leftOf('12.00', [{ amount: '3.00' }])).toBe(900);
    expect(leftOf('12.00', [{ amount: '3.00' }, { amount: '4.00' }])).toBe(500);
    expect(leftOf('12.00', [{ amount: '3.00' }, { amount: '4.00' }, { amount: '5.00' }])).toBe(0);
    expect(money(leftOf('12.00', [{ amount: '3.00' }]))).toBe('9.00');
  });

  it('adds fils without floating point drift', () => {
    expect(leftOf('0.30', [{ amount: '0.10' }, { amount: '0.20' }])).toBe(0);
    expect(fils('3.21')).toBe(321);
  });

  it('works on the size of a negative difference (the bank holds more)', () => {
    expect(leftOf('-2.00', [{ amount: '0.50' }])).toBe(150);
  });

  it('says which side holds less', () => {
    expect(diffTitle({ bank: '528.00', app: '540.00', diff: '12.00', cycleStart: '2026-11-01' })).toBe('البنك أقل بـ 12 د.إ');
    expect(diffTitle({ bank: '530.00', app: '527.50', diff: '-2.50', cycleStart: '2026-11-01' })).toBe('البنك أكثر بـ 2.50 د.إ');
  });

  it('says what is saved now and what waits (B-25)', () => {
    const left = leftOf('18.50', [{ amount: '15.50' }]);
    expect(left).toBe(300);
    expect(laterLabel(fils('18.50') - left, left)).toBe('سجّل 15.50 الآن، والباقي 3 لاحقًا');
  });

  it('names the save button by count', () => {
    expect(settleLabel(1, false)).toBe('سجّل المصروف');
    expect(settleLabel(2, false)).toBe('سجّل المصروفين');
    expect(settleLabel(3, false)).toBe('سجّل 3 مصاريف');
    expect(settleLabel(11, false)).toBe('سجّل 11 مصروفًا');
    expect(settleLabel(1, true)).toBe('سجّل الدخل');
  });
});
