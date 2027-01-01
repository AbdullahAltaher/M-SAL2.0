import { BankBalance, Money } from '../../core/api/models';
import { formatMoney, moneyText } from '../../core/util/money';

/**
 * The difference from the bank (BANK-SMS.md B-24), as the bar and "سجّل الفرق" show it. Sums are
 * made in fils (hundredths), so 3 + 4 + 5 is exactly 12.
 */

export function fils(v: Money | number | string | null | undefined): number {
  return Math.round((Number(v) || 0) * 100);
}

/** What is left of the difference after the lines added so far, in fils (never below 0). */
export function leftOf(total: Money, lines: { amount: string }[]): number {
  return Math.max(0, Math.abs(fils(total)) - lines.reduce((s, l) => s + fils(l.amount), 0));
}

/** Fils back to the API's money ("9.00"). */
export function money(f: number): string {
  return (f / 100).toFixed(2);
}

/** "البنك أقل بـ 12 د.إ", or "أكثر" when the bank holds more. */
export function diffTitle(b: BankBalance): string {
  return 'البنك ' + (Number(b.diff) > 0 ? 'أقل' : 'أكثر') + ' بـ ' + moneyText(Math.abs(Number(b.diff)));
}

/**
 * B-26: a skipped difference seems to be gone. What was skipped is negative when the bank held more
 * (it left the bank), positive when it held less (it came back).
 */
export function goneTexts(skipped: Money): { title: string; sub: string; no: string } {
  const left = Number(skipped) < 0;
  return {
    title: 'ما عاد نحسب الـ ' + moneyText(Math.abs(Number(skipped))) + ' اللي تخطيتها',
    sub: left ? 'يبين إنها طلعت من البنك. صح؟' : 'يبين إنها رجعت للبنك. صح؟',
    no: left ? 'لا، بعدها موجودة' : 'لا، ما رجعت',
  };
}

/** Saving a part (B-25): "سجّل 15.50 الآن، والباقي 3 لاحقًا". Both in fils. */
export function laterLabel(added: number, left: number): string {
  return `سجّل ${formatMoney(money(added))} الآن، والباقي ${formatMoney(money(left))} لاحقًا`;
}

/** The save button: "سجّل المصروف", "سجّل المصروفين", "سجّل 3 مصاريف", "سجّل 11 مصروفًا"; or income. */
export function settleLabel(n: number, income: boolean): string {
  if (income) return n === 1 ? 'سجّل الدخل' : n === 2 ? 'سجّل الدخلين' : `سجّل ${n} عمليات دخل`;
  return n === 1 ? 'سجّل المصروف' : n === 2 ? 'سجّل المصروفين' : n <= 10 ? `سجّل ${n} مصاريف` : `سجّل ${n} مصروفًا`;
}
