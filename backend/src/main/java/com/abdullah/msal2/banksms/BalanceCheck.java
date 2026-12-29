package com.abdullah.msal2.banksms;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import com.abdullah.msal2.cycles.CycleData;
import com.abdullah.msal2.cycles.CycleSummary;
import com.abdullah.msal2.cycles.Cycles;
import com.abdullah.msal2.expenses.EntryData;
import com.abdullah.msal2.system.money.Money;

/**
 * Does the app match the bank? (BANK-SMS.md B-24). Pure logic, no Spring.
 * <p>
 * Some debits come with no message (fees abroad, VAT, a charity box at the cash machine), so the
 * bank can hold less than the app thinks. Every debit message ends with the balance after it:
 * <pre>
 * app  = what is left in the open cycle − the account's messages still waiting for review − the accepted difference
 * diff = app − the balance of the latest message
 * </pre>
 * The waiting messages are already gone from the bank, so the order they are approved in does not
 * matter. A debit with no message shows with the first message after it. A positive difference
 * means the bank holds less (expenses are missing), a negative one that it holds more.
 * <p>
 * An accepted difference can go away by itself: 1000.00 more in the bank, skipped, then withdrawn
 * with no message. Taken off the app still, it would turn into a false difference the other way.
 * So it counts only while the bank still holds it ({@link #counts}).
 * <p>
 * Nothing is compared without a balance, without an open cycle that started by today, with a
 * balance from another cycle (before a new salary, or the open cycle deleted), while a waiting
 * message is dated before the cycle (it will not count in it), or while a pasted message waits
 * whose debit is not known to be in the balance (it may be older or newer, B-23). Entries dated
 * after today are not in the bank yet.
 */
public final class BalanceCheck {

	/**
	 * @param cycleId the open cycle the comparison is made in ("تخطَّ" keeps its offset there)
	 * @param offset  the difference accepted with "تخطَّ" in this cycle, already in {@code app}; zero
	 *                when it no longer counts
	 * @param settled a difference was accepted, and the app matches the bank exactly without it: it
	 *                is gone and can be forgotten
	 * @param cycleStart the first day an operation of "سجّل الفرق" may have
	 */
	public record Result(BigDecimal bank, BigDecimal app, BigDecimal diff, UUID cycleId, BigDecimal offset,
			boolean settled, LocalDate cycleStart) {

		public boolean matches() {
			return diff.signum() == 0;
		}
	}

	private BalanceCheck() {
	}

	public static Optional<Result> of(List<CycleData> cycles, List<EntryData> entries, List<PendingEntries.Row> waiting,
			SmsLinks.Balance balance, LocalDate today) {
		if (balance == null || balance.bank() == null) {
			return Optional.empty();
		}
		Optional<CycleData> found = openCycle(cycles, today);
		if (found.isEmpty() || !found.get().id().equals(balance.cycleId())) {
			return Optional.empty();
		}
		CycleData open = found.get();
		if (waiting.stream().anyMatch(p -> !p.inBankBalance() || p.entryDate().isBefore(open.startDate()))) {
			return Optional.empty();
		}
		List<EntryData> done = entries.stream().filter(e -> !e.date().isAfter(today)).toList();
		BigDecimal remaining = CycleSummary.of(cycles, open, done, today).remaining();
		BigDecimal accepted = open.id().equals(balance.offsetCycleId()) && balance.offset() != null
				? Money.round(balance.offset()) : Money.ZERO;
		BigDecimal pending = Money.sum(waiting.stream().map(PendingEntries.Row::amount).toList());
		BigDecimal held = Money.round(remaining.subtract(pending));
		BigDecimal bank = Money.round(balance.bank());
		BigDecimal real = held.subtract(bank);
		BigDecimal offset = counts(accepted, real) ? accepted : Money.ZERO;
		BigDecimal app = Money.round(held.subtract(offset));
		return Optional.of(new Result(bank, app, Money.round(app.subtract(bank)), open.id(), offset,
				accepted.signum() != 0 && real.signum() == 0, open.startDate()));
	}

	/**
	 * Does the accepted difference still count? Not once the app matches the bank without it, or
	 * passed it by less than it was: 1000.00 more was skipped, then 1003.00 left the bank, so only
	 * the 3.00 shows. When it passed by more, it is something else: a fee of 3.00 was skipped, then
	 * 1000.00 came in, and that is 1000.00 and not 997.00.
	 *
	 * @param real what the app holds less the bank, without the accepted difference
	 */
	private static boolean counts(BigDecimal accepted, BigDecimal real) {
		boolean passed = real.signum() != accepted.signum();
		return !(passed && real.abs().compareTo(accepted.abs()) < 0);
	}

	/** The latest cycle, if it started by today: the one a balance is compared in. */
	public static Optional<CycleData> openCycle(List<CycleData> cycles, LocalDate today) {
		if (cycles.isEmpty()) {
			return Optional.empty();
		}
		CycleData last = Cycles.sorted(cycles).getLast();
		return last.startDate().isAfter(today) ? Optional.empty() : Optional.of(last);
	}

	/**
	 * Is a pasted message the latest one (B-23)? Only when its figures follow the balance kept
	 * exactly: the balance before it (its own plus its amount) is the one kept, in the same cycle.
	 * An older message, or a newer one after a debit with no message, is not known to be.
	 */
	public static boolean follows(SmsLinks.Balance kept, BigDecimal amount, BigDecimal balance, UUID openCycleId) {
		return kept != null && kept.bank() != null && balance != null && openCycleId != null
				&& openCycleId.equals(kept.cycleId()) && balance.add(amount).compareTo(kept.bank()) == 0;
	}
}
