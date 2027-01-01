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
 * app  = what is left in the open cycle − the account's messages still waiting for review − the accepted difference, while it counts
 * diff = app − the balance of the latest message
 * </pre>
 * The waiting messages are already gone from the bank, so the order they are approved in does not
 * matter. A debit with no message shows with the first message after it. A positive difference
 * means the bank holds less (expenses are missing), a negative one that it holds more.
 * <p>
 * An accepted difference can go away by itself: 1000.00 more in the bank, skipped, then withdrawn
 * with no message. Taken off the app still, it would turn into a false difference the other way.
 * So it has a {@link SkipState}, decided when something changes ({@link #next}) and kept (B-26).
 * <p>
 * Nothing is compared without a balance, without an open cycle that started by today, with a
 * balance from another cycle (before a new salary, or the open cycle deleted), while a waiting
 * message is dated before the cycle (it will not count in it), or while a pasted message waits
 * whose debit is not known to be in the balance (it may be older or newer, B-23). Entries dated
 * after today are not in the bank yet.
 */
public final class BalanceCheck {

	/** What is left beside an accepted difference that went is small: a tenth of it, at most (B-26). */
	private static final BigDecimal TENTH = new BigDecimal("0.1");

	/** What became of the difference accepted with "تخطَّ" (V13, B-26). */
	public enum SkipState {
		/** Counted, and watched. */
		AUTO,
		/** It seems to have left the bank: not counted, and the user is told. */
		GONE,
		/** The user said it is still there: counted, and not decided again. */
		HELD
	}

	/**
	 * @param cycleId  the open cycle the comparison is made in ("تخطَّ" keeps its offset there)
	 * @param offset   the part of {@code accepted} already in {@code app}: all of it or zero
	 * @param accepted the difference accepted with "تخطَّ" in this cycle, or zero
	 * @param cycleStart the first day an operation of "سجّل الفرق" may have
	 */
	public record Result(BigDecimal bank, BigDecimal app, BigDecimal diff, UUID cycleId, BigDecimal offset,
			BigDecimal accepted, SkipState state, LocalDate cycleStart) {

		public boolean matches() {
			return diff.signum() == 0;
		}

		/** The app less the bank, with nothing accepted. */
		public BigDecimal real() {
			return diff.add(offset);
		}

		/** The same figures once the accepted difference is in another state. */
		Result in(SkipState next) {
			return result(bank, app.add(offset), cycleId, accepted, next, cycleStart);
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
		return Optional.of(result(Money.round(balance.bank()), held, open.id(), accepted,
				accepted.signum() == 0 ? SkipState.AUTO : balance.state(), open.startDate()));
	}

	/**
	 * Whatever was accepted, two equal figures are no difference: the app and the bank hold the same,
	 * or are apart by exactly what was accepted. Only the user's own word ("HELD") is above that.
	 *
	 * @param held what the app holds, with nothing accepted
	 */
	private static Result result(BigDecimal bank, BigDecimal held, UUID cycleId, BigDecimal accepted, SkipState state,
			LocalDate cycleStart) {
		BigDecimal real = held.subtract(bank);
		boolean counts = switch (state) {
			case HELD -> true;
			case AUTO -> real.signum() != 0;
			case GONE -> real.compareTo(accepted) == 0;
		};
		BigDecimal offset = counts ? accepted : Money.ZERO;
		BigDecimal app = Money.round(held.subtract(offset));
		return new Result(bank, app, Money.round(app.subtract(bank)), cycleId, offset, accepted, state, cycleStart);
	}

	/**
	 * What became of the accepted difference, after a change (B-26).
	 * <ul>
	 * <li>The app and the bank are apart by exactly it: it is there, even if it was thought gone (a
	 * message that was missed is pasted, or an ignored one is written by hand).
	 * <li>They are equal without it: it is gone.
	 * <li>The bank's side moved, and what is left without it is small beside it: it is gone, with a
	 * fee or a small refund. 1000.00 accepted and 1003.00 out is 3.00. With 1200.00 out, or an income
	 * of 20.00 after a fee of 12.00, nobody can tell, so the whole amount shows.
	 * <li>A message of about its amount is ignored: that took it out, whatever else is missing. So
	 * the order messages are ignored in does not matter.
	 * </ul>
	 * What the user records by hand only moves the app, so it never decides by "small": the
	 * difference goes down by exactly what was recorded.
	 *
	 * @param bankMoved a message came, or one was ignored
	 * @param ignored   the amount of the ignored message, or null
	 */
	public static SkipState next(Result r, boolean bankMoved, BigDecimal ignored) {
		BigDecimal accepted = r.accepted();
		if (accepted.signum() == 0 || r.real().compareTo(accepted) == 0) {
			return SkipState.AUTO;
		}
		if (r.state() != SkipState.AUTO) {
			return r.state();
		}
		boolean gone = r.real().signum() == 0 || bankMoved && small(r.real(), accepted)
				|| ignored != null && accepted.signum() < 0 && small(ignored.add(accepted), accepted);
		return gone ? SkipState.GONE : SkipState.AUTO;
	}

	private static boolean small(BigDecimal left, BigDecimal accepted) {
		return left.abs().compareTo(accepted.abs().multiply(TENTH)) <= 0;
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
