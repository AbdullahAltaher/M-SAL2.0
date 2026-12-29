package com.abdullah.msal2.banksms;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.Test;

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
				BigDecimal.ZERO, null);
	}

	private static EntryData expense(String amount, String date) {
		return new EntryData(UUID.randomUUID(), EntryType.EXPENSE, new BigDecimal(amount), "x", null,
				LocalDate.parse(date), ACCOUNT, Instant.EPOCH, null);
	}

	private static EntryData income(String amount, String date) {
		return new EntryData(UUID.randomUUID(), EntryType.INCOME, new BigDecimal(amount), "x", null,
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
				new BigDecimal("3.21"), CYCLE.id());
		BalanceCheck.Result r = check(List.of(), List.of(), skipped);
		assertThat(r.matches()).isTrue();
		assertThat(r.offset()).isEqualTo("3.21");
		assertThat(r.cycleId()).isEqualTo(CYCLE.id());

		SmsLinks.Balance oldCycle = new SmsLinks.Balance(new BigDecimal("540.00"), Instant.EPOCH, CYCLE.id(),
				new BigDecimal("3.21"), UUID.randomUUID());
		assertThat(check(List.of(), List.of(), oldCycle).diff()).isEqualTo("3.21");
	}

	private static BalanceCheck.Result skipped(String offset, String bank) {
		return check(List.of(), List.of(), new SmsLinks.Balance(new BigDecimal(bank), Instant.EPOCH, CYCLE.id(),
				new BigDecimal(offset), CYCLE.id()));
	}

	@Test
	void anAcceptedDifferenceCountsOnlyWhileTheBankHoldsIt() {
		// the app holds 543.21; the bank held 100.00 more, and it was skipped
		assertThat(skipped("-100.00", "643.21").diff()).isEqualTo("0.00");
		assertThat(skipped("-100.00", "643.21").settled()).isFalse();
		// all of it left: they match, and it is forgotten
		assertThat(skipped("-100.00", "543.21").diff()).isEqualTo("0.00");
		assertThat(skipped("-100.00", "543.21").offset()).isEqualTo("0.00");
		assertThat(skipped("-100.00", "543.21").settled()).isTrue();
		// with a fee of 3.00: only the fee, and the app's own figure
		assertThat(skipped("-100.00", "540.21").diff()).isEqualTo("3.00");
		assertThat(skipped("-100.00", "540.21").app()).isEqualTo("543.21");
		assertThat(skipped("-100.00", "540.21").settled()).isFalse();
		// part of it, or more on top of it
		assertThat(skipped("-100.00", "583.21").diff()).isEqualTo("60.00");
		assertThat(skipped("-100.00", "653.21").diff()).isEqualTo("-10.00");

		// the other way: a fee of 12.00 skipped, then given back, or a deposit that has nothing to do with it
		assertThat(skipped("12.00", "531.21").diff()).isEqualTo("0.00");
		assertThat(skipped("12.00", "543.21").diff()).isEqualTo("0.00");
		assertThat(skipped("12.00", "528.21").diff()).isEqualTo("3.00");
		assertThat(skipped("12.00", "1031.21").diff()).isEqualTo("-500.00");
		// nothing skipped: nothing to forget
		assertThat(check(List.of(), List.of(), bank("543.21")).settled()).isFalse();
	}

	@Test
	void onlyTheOpenCycleCounts() {
		CycleData next = new CycleData(UUID.randomUUID(), LocalDate.parse("2026-11-10"), new BigDecimal("1000.00"), null);
		SmsLinks.Balance inNext = new SmsLinks.Balance(new BigDecimal("1000.00"), Instant.EPOCH, next.id(), BigDecimal.ZERO,
				null);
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
				new SmsLinks.Balance(null, null, CYCLE.id(), BigDecimal.ZERO, null), TODAY)).isEmpty();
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
