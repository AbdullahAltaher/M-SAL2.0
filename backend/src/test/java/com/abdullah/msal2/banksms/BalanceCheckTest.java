package com.abdullah.msal2.banksms;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.abdullah.msal2.banksms.BalanceCheck.SkipState;
import com.abdullah.msal2.cycles.CycleData;
import com.abdullah.msal2.expenses.EntryData;
import com.abdullah.msal2.expenses.EntryType;

/**
 * The app against the bank (BANK-SMS.md B-24), with the owner's example: the app and the bank both
 * at 543.21, then a fee of 3.21 with no message. All figures are made up.
 */
class BalanceCheckTest {

	private static final LocalDate TODAY = LocalDate.parse("2026-11-11");
	private static final UUID ACCOUNT = UUID.randomUUID();
	private static final CycleData CYCLE = new CycleData(UUID.randomUUID(), LocalDate.parse("2026-11-01"),
			new BigDecimal("543.21"), LocalDate.parse("2026-12-01"));

	private static SmsLinks.Balance bank(String balance) {
		return new SmsLinks.Balance(new BigDecimal(balance), Instant.parse("2026-11-11T08:00:00Z"), CYCLE.id(),
				BigDecimal.ZERO, null, SkipState.AUTO);
	}

	private static EntryData expense(String amount, String date) {
		return new EntryData(UUID.randomUUID(), EntryType.EXPENSE, new BigDecimal(amount), "x", "", null,
				LocalDate.parse(date), ACCOUNT, Instant.EPOCH, null);
	}

	private static EntryData income(String amount, String date) {
		return new EntryData(UUID.randomUUID(), EntryType.INCOME, new BigDecimal(amount), "x", "", null,
				LocalDate.parse(date), ACCOUNT, Instant.EPOCH, null);
	}

	private static PendingEntries.Row waiting(String amount, String date) {
		return new PendingEntries.Row(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), ACCOUNT,
				new BigDecimal(amount), "SHOP", null, Instant.EPOCH, LocalDate.parse(date), "sms", "hash", true);
	}

	private static BalanceCheck.Result check(List<EntryData> entries, List<PendingEntries.Row> waiting,
			SmsLinks.Balance balance) {
		return BalanceCheck.of(List.of(CYCLE), entries, waiting, balance, TODAY).orElseThrow();
	}

	@Test
	void theAppAndTheBankMatch() {
		BalanceCheck.Result r = check(List.of(), List.of(), bank("543.21"));
		assertThat(r.matches()).isTrue();
		assertThat(r.app()).isEqualTo("543.21");
		assertThat(r.diff()).isEqualTo("0.00");
	}

	@Test
	void aFeeWithNoMessageShowsWithTheNextMessage() {
		// 3.21 left with no message, then 12.00 with one: the bank says 528.00, the app 531.21
		BalanceCheck.Result r = check(List.of(), List.of(waiting("12.00", "2026-11-11")), bank("528.00"));
		assertThat(r.bank()).isEqualTo("528.00");
		assertThat(r.app()).isEqualTo("531.21");
		assertThat(r.diff()).isEqualTo("3.21");
		assertThat(r.matches()).isFalse();
	}

	@Test
	void theOrderMessagesAreApprovedInDoesNotMatter() {
		// 10.00 then 20.00: the latest balance is 513.21. Approving the second first is no difference
		SmsLinks.Balance latest = bank("513.21");
		assertThat(check(List.of(), List.of(waiting("10.00", "2026-11-11"), waiting("20.00", "2026-11-11")), latest)
				.diff()).isEqualTo("0.00");
		assertThat(check(List.of(expense("20.00", "2026-11-11")), List.of(waiting("10.00", "2026-11-11")), latest)
				.diff()).isEqualTo("0.00");
		assertThat(check(List.of(expense("20.00", "2026-11-11"), expense("10.00", "2026-11-11")), List.of(), latest)
				.diff()).isEqualTo("0.00");
	}

	@Test
	void anIgnoredDebitIsADifference() {
		// "تجاهل" deletes the request, but the money left the bank
		assertThat(check(List.of(), List.of(), bank("531.21")).diff()).isEqualTo("12.00");
	}

	@Test
	void whenTheBankHoldsMoreTheDifferenceIsNegative() {
		// a refund the app does not know of
		BalanceCheck.Result r = check(List.of(expense("40.00", "2026-11-05")), List.of(), bank("528.21"));
		assertThat(r.app()).isEqualTo("503.21");
		assertThat(r.diff()).isEqualTo("-25.00");
		assertThat(check(List.of(expense("40.00", "2026-11-05"), income("25.00", "2026-11-11")), List.of(),
				bank("528.21")).matches()).isTrue();
	}

	@Test
	void entriesAfterTodayAreNotInTheBankYet() {
		assertThat(check(List.of(expense("100.00", "2026-11-20")), List.of(), bank("543.21")).matches()).isTrue();
	}

	@Test
	void theAcceptedDifferenceCountsOnlyInItsCycle() {
		SmsLinks.Balance skipped = new SmsLinks.Balance(new BigDecimal("540.00"), Instant.EPOCH, CYCLE.id(),
				new BigDecimal("3.21"), CYCLE.id(), SkipState.AUTO);
		BalanceCheck.Result r = check(List.of(), List.of(), skipped);
		assertThat(r.matches()).isTrue();
		assertThat(r.offset()).isEqualTo("3.21");
		assertThat(r.cycleId()).isEqualTo(CYCLE.id());

		SmsLinks.Balance oldCycle = new SmsLinks.Balance(new BigDecimal("540.00"), Instant.EPOCH, CYCLE.id(),
				new BigDecimal("3.21"), UUID.randomUUID(), SkipState.AUTO);
		assertThat(check(List.of(), List.of(), oldCycle).diff()).isEqualTo("3.21");
	}

	// ── An accepted difference that goes away by itself (B-26) ───

	/** The app holds 543.21; {@code accepted} was skipped, in this state, and the bank holds {@code bank}. */
	private static BalanceCheck.Result skipped(String accepted, String bank, SkipState state) {
		return check(List.of(), List.of(), new SmsLinks.Balance(new BigDecimal(bank), Instant.EPOCH, CYCLE.id(),
				new BigDecimal(accepted), CYCLE.id(), state));
	}

	/** The same once a message came. */
	private static BalanceCheck.Result afterAMessage(String accepted, String bank) {
		BalanceCheck.Result r = skipped(accepted, bank, SkipState.AUTO);
		return r.in(BalanceCheck.next(r, true, null));
	}

	@Test
	void anAcceptedDifferenceIsGoneWhenWhatIsLeftIsSmall() {
		// the bank held 100.00 more, and it was skipped; it is there
		assertThat(afterAMessage("-100.00", "643.21").state()).isEqualTo(SkipState.AUTO);
		assertThat(afterAMessage("-100.00", "643.21").diff()).isEqualTo("0.00");
		// all of it left
		assertThat(afterAMessage("-100.00", "543.21").state()).isEqualTo(SkipState.GONE);
		assertThat(afterAMessage("-100.00", "543.21").diff()).isEqualTo("0.00");
		assertThat(afterAMessage("-100.00", "543.21").offset()).isEqualTo("0.00");
		// with a fee of 3.00, or with 3.00 given back: only that, and the app's own figure
		assertThat(afterAMessage("-100.00", "540.21").diff()).isEqualTo("3.00");
		assertThat(afterAMessage("-100.00", "540.21").app()).isEqualTo("543.21");
		assertThat(afterAMessage("-100.00", "546.21").diff()).isEqualTo("-3.00");
		// a fee of 12.00 skipped, then given back
		assertThat(afterAMessage("12.00", "531.21").diff()).isEqualTo("0.00");
		assertThat(afterAMessage("12.00", "531.21").state()).isEqualTo(SkipState.AUTO);
		assertThat(afterAMessage("12.00", "543.21").state()).isEqualTo(SkipState.GONE);
	}

	@Test
	void aTenthIsSmallAndAnythingMoreShowsWhole() {
		// 110.00 out after 100.00 was skipped: a tenth is left. 110.01, or 89.99: nobody can tell
		assertThat(afterAMessage("-100.00", "533.21").diff()).isEqualTo("10.00");
		assertThat(afterAMessage("-100.00", "533.20").diff()).isEqualTo("110.01");
		assertThat(afterAMessage("-100.00", "553.21").diff()).isEqualTo("-10.00");
		assertThat(afterAMessage("-100.00", "553.22").diff()).isEqualTo("89.99");
		// the whole amount, with no step at twice the skipped one
		assertThat(afterAMessage("-100.00", "444.21").diff()).isEqualTo("199.00");
		assertThat(afterAMessage("-100.00", "443.21").diff()).isEqualTo("200.00");
		assertThat(afterAMessage("-100.00", "653.21").diff()).isEqualTo("-10.00");
		// an income of 20.00 after a fee of 12.00 was skipped is 20.00, not 8.00
		assertThat(afterAMessage("12.00", "551.21").diff()).isEqualTo("-20.00");
		assertThat(afterAMessage("12.00", "1031.21").diff()).isEqualTo("-500.00");
	}

	@Test
	void recordingByHandNeverDecidesBySmall() {
		// 196.79 out after 100.00 was skipped; what is recorded moves only the app
		BalanceCheck.Result r = skipped("-100.00", "540.21", SkipState.AUTO);
		assertThat(BalanceCheck.next(r, false, null)).isEqualTo(SkipState.AUTO);
		assertThat(r.diff()).isEqualTo("103.00");
		// but two equal figures are no difference, whoever made them equal
		BalanceCheck.Result equal = skipped("-100.00", "543.21", SkipState.AUTO);
		assertThat(equal.matches()).isTrue();
		assertThat(BalanceCheck.next(equal, false, null)).isEqualTo(SkipState.GONE);
	}

	@Test
	void theDecisionIsKeptUntilTheFiguresSayItIsThere() {
		// gone, then 45.00 more in the bank: 45.00, and not 55.00 the other way
		BalanceCheck.Result gone = skipped("-100.00", "588.21", SkipState.GONE);
		assertThat(gone.diff()).isEqualTo("-45.00");
		assertThat(BalanceCheck.next(gone, true, null)).isEqualTo(SkipState.GONE);
		// apart by exactly the skipped amount again: it was there all along
		BalanceCheck.Result back = skipped("-100.00", "643.21", SkipState.GONE);
		assertThat(back.matches()).isTrue();
		assertThat(BalanceCheck.next(back, false, null)).isEqualTo(SkipState.AUTO);
	}

	@Test
	void theUsersWordIsAboveEqualFigures() {
		BalanceCheck.Result held = skipped("-100.00", "543.21", SkipState.HELD);
		assertThat(held.diff()).isEqualTo("100.00");
		assertThat(BalanceCheck.next(held, true, new BigDecimal("100.00"))).isEqualTo(SkipState.HELD);
		assertThat(BalanceCheck.next(skipped("-100.00", "643.21", SkipState.HELD), true, null)).isEqualTo(SkipState.AUTO);
	}

	@Test
	void anIgnoredMessageOfAboutTheAmountTookItOut() {
		// 300.00 missing in all, one message of 101.00 ignored
		BalanceCheck.Result r = skipped("-100.00", "342.21", SkipState.AUTO);
		assertThat(BalanceCheck.next(r, true, new BigDecimal("101.00"))).isEqualTo(SkipState.GONE);
		assertThat(BalanceCheck.next(r, true, new BigDecimal("111.00"))).isEqualTo(SkipState.AUTO);
		// a debit cannot give a skipped fee back
		assertThat(BalanceCheck.next(skipped("12.00", "500.00", SkipState.AUTO), true, new BigDecimal("12.00")))
				.isEqualTo(SkipState.AUTO);
		// nothing skipped: nothing to decide
		assertThat(BalanceCheck.next(check(List.of(), List.of(), bank("543.21")), true, null)).isEqualTo(SkipState.AUTO);
	}

	@Test
	void onlyTheOpenCycleCounts() {
		CycleData next = new CycleData(UUID.randomUUID(), LocalDate.parse("2026-11-10"), new BigDecimal("1000.00"), null);
		SmsLinks.Balance inNext = new SmsLinks.Balance(new BigDecimal("1000.00"), Instant.EPOCH, next.id(), BigDecimal.ZERO,
				null, SkipState.AUTO);
		// an expense of the old cycle is not in the new one's allowance
		Optional<BalanceCheck.Result> r = BalanceCheck.of(List.of(CYCLE, next), List.of(expense("50.00", "2026-11-05")),
				List.of(), inNext, TODAY);
		assertThat(r).get().extracting(BalanceCheck.Result::diff).isEqualTo(new BigDecimal("0.00"));
		assertThat(r.get().cycleId()).isEqualTo(next.id());
	}

	@Test
	void nothingIsComparedWithoutABalanceOrAnOpenCycle() {
		assertThat(BalanceCheck.of(List.of(CYCLE), List.of(), List.of(), null, TODAY)).isEmpty();
		assertThat(BalanceCheck.of(List.of(CYCLE), List.of(), List.of(),
				new SmsLinks.Balance(null, null, CYCLE.id(), BigDecimal.ZERO, null, SkipState.AUTO), TODAY)).isEmpty();
		// a balance from before the salary means nothing in the new cycle
		CycleData salary = new CycleData(UUID.randomUUID(), LocalDate.parse("2026-11-11"), new BigDecimal("5000"), null);
		assertThat(BalanceCheck.of(List.of(CYCLE, salary), List.of(), List.of(), bank("543.21"), TODAY)).isEmpty();
		assertThat(BalanceCheck.of(List.of(), List.of(), List.of(), bank("543.21"), TODAY)).isEmpty();
		// the cycle starts after today
		CycleData later = new CycleData(UUID.randomUUID(), LocalDate.parse("2026-11-20"), BigDecimal.TEN, null);
		assertThat(BalanceCheck.of(List.of(CYCLE, later), List.of(), List.of(), bank("543.21"), TODAY)).isEmpty();
		// a message waiting from before the cycle will not count in it
		assertThat(BalanceCheck.of(List.of(CYCLE), List.of(), List.of(waiting("5.00", "2026-10-31")), bank("538.21"),
				TODAY)).isEmpty();
		// a pasted message not known to be in the balance waits
		PendingEntries.Row pasted = new PendingEntries.Row(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
				ACCOUNT, new BigDecimal("5.00"), "SHOP", null, Instant.EPOCH, TODAY, "sms", "hash", false);
		assertThat(BalanceCheck.of(List.of(CYCLE), List.of(), List.of(pasted), bank("538.21"), TODAY)).isEmpty();
	}

	@Test
	void aPastedMessageIsTheLatestOnlyWhenItFollowsTheBalanceKept() {
		SmsLinks.Balance kept = bank("2995.00");
		// 12.00 leaving 2983.00 comes right after 2995.00
		assertThat(BalanceCheck.follows(kept, new BigDecimal("12.00"), new BigDecimal("2983.00"), CYCLE.id())).isTrue();
		// older (it left 2995.00 + 5.00 before), or after a debit with no message, or in another cycle
		assertThat(BalanceCheck.follows(kept, new BigDecimal("5.00"), new BigDecimal("3000.00"), CYCLE.id())).isFalse();
		assertThat(BalanceCheck.follows(kept, new BigDecimal("12.00"), new BigDecimal("2980.00"), CYCLE.id())).isFalse();
		assertThat(BalanceCheck.follows(kept, new BigDecimal("12.00"), new BigDecimal("2983.00"), UUID.randomUUID()))
				.isFalse();
		assertThat(BalanceCheck.follows(null, new BigDecimal("12.00"), new BigDecimal("2983.00"), CYCLE.id())).isFalse();
		assertThat(BalanceCheck.follows(kept, new BigDecimal("12.00"), null, CYCLE.id())).isFalse();
	}
}
