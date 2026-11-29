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
 * Nothing is compared without a balance, without an open cycle that started by today, with a
 * balance from another cycle (before a new salary, or the open cycle deleted), while a waiting
 * message is dated before the cycle (it will not count in it), or while a pasted message waits
 * whose debit is not known to be in the balance (it may be older or newer, B-23). Entries dated
 * after today are not in the bank yet.
 */
public final class BalanceCheck {

	/**
	 * @param cycleId the open cycle the comparison is made in ("تخطَّ" keeps its offset there)
	 * @param offset  the difference accepted with "تخطَّ" in this cycle, already in {@code app}
	 * @param cycleStart the first day an operation of "سجّل الفرق" may have
	 */
	public record Result(BigDecimal bank, BigDecimal app, BigDecimal diff, UUID cycleId, BigDecimal offset,
			LocalDate cycleStart) {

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
		BigDecimal offset = open.id().equals(balance.offsetCycleId()) && balance.offset() != null
				? Money.round(balance.offset()) : Money.ZERO;
		BigDecimal pending = Money.sum(waiting.stream().map(PendingEntries.Row::amount).toList());
		BigDecimal app = Money.round(remaining.subtract(pending).subtract(offset));
		BigDecimal bank = Money.round(balance.bank());
		return Optional.of(new Result(bank, app, Money.round(app.subtract(bank)), open.id(), offset, open.startDate()));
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
