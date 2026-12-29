package com.abdullah.msal2.banksms;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Optional;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.abdullah.msal2.banksms.BankSmsDtos.BankBalanceResponse;
import com.abdullah.msal2.cycles.CycleData;
import com.abdullah.msal2.cycles.Ledger;
import com.abdullah.msal2.cycles.LedgerService;
import com.abdullah.msal2.system.money.Money;

/**
 * The app against the bank for one account (BANK-SMS.md B-24, {@link BalanceCheck}). The balance
 * is kept only until the two match, like the message itself (B-07): every change from the bank's
 * messages (a message, approving, ignoring, "سجّل الفرق", "تخطَّ") clears it once they do.
 */
@Service
public class BankBalances {

	private final SmsLinks links;
	private final PendingEntries pending;
	private final LedgerService ledgers;

	public BankBalances(SmsLinks links, PendingEntries pending, LedgerService ledgers) {
		this.links = links;
		this.pending = pending;
		this.ledgers = ledgers;
	}

	/**
	 * What a new debit does to the balance kept, decided before its pending entry is saved.
	 *
	 * @param save      the balance to keep after it, or null to keep what is there
	 * @param cycleId   the open cycle it is kept in
	 * @param inBalance whether the debit is known to be in the balance kept
	 */
	public record Arrival(String suffix, BigDecimal save, UUID cycleId, Instant at, boolean inBalance) {
	}

	/**
	 * From the shortcut, messages come in order: its balance is the latest. One without a balance
	 * moves the kept one down by its amount. A pasted message (B-23) moves it only when it follows
	 * it exactly; otherwise nothing is compared while it waits (BANK-SMS.md 4.10).
	 */
	public Arrival arrival(UUID userId, UUID accountId, AdibSmsParser.Debit debit, boolean pasted, Instant now,
			LocalDate today) {
		UUID open = BalanceCheck.openCycle(ledgers.load(userId, accountId).cycles(), today).map(CycleData::id)
				.orElse(null);
		SmsLinks.Balance kept = links.balanceOf(userId, accountId).orElse(null);
		if (pasted) {
			boolean follows = BalanceCheck.follows(kept, debit.amount(), debit.balance(), open);
			return new Arrival(debit.suffix(), follows ? debit.balance() : null, open, now, follows);
		}
		if (debit.balance() != null) {
			return new Arrival(debit.suffix(), debit.balance(), open, now, true);
		}
		boolean sameCycle = kept != null && kept.bank() != null && open != null && open.equals(kept.cycleId());
		return new Arrival(debit.suffix(), sameCycle ? kept.bank().subtract(debit.amount()) : null, open, now, true);
	}

	/** After the pending entry is saved. */
	public void keep(UUID userId, Arrival arrival) {
		if (arrival.save() != null) {
			links.saveBalance(userId, arrival.suffix(), arrival.save(), arrival.at(), arrival.cycleId());
		}
	}

	/** The comparison, matched or not, or empty when there is nothing to compare. */
	public Optional<BalanceCheck.Result> check(UUID userId, Ledger ledger, LocalDate today) {
		UUID accountId = ledger.account().getId();
		return links.balanceOf(userId, accountId).flatMap(balance -> BalanceCheck.of(ledger.cycles(), ledger.entries(),
				pending.ofAccount(accountId), balance, today));
	}

	/** For home: the difference to show above the account card, or null when they match. */
	public BankBalanceResponse shown(UUID userId, Ledger ledger, LocalDate today) {
		return check(userId, ledger, today).filter(r -> !r.matches()).map(BankBalanceResponse::of).orElse(null);
	}

	/**
	 * After a change: returns the difference that is left, if any, and clears the balance once the
	 * app matches the bank with no message of the account waiting for review. While one waits, the
	 * balance stays: "تجاهل" on it makes a difference (B-24). An accepted difference that is gone
	 * is forgotten here, so it does not count against a later one.
	 */
	@Transactional
	public Optional<BalanceCheck.Result> refresh(UUID userId, UUID accountId, LocalDate today) {
		Optional<BalanceCheck.Result> result = check(userId, ledgers.load(userId, accountId), today);
		if (result.isPresent() && result.get().settled()) {
			links.saveOffset(userId, accountId, Money.ZERO, null);
		}
		if (result.isPresent() && result.get().matches()) {
			if (pending.ofAccount(accountId).isEmpty()) {
				links.clearBalance(userId, accountId);
			}
			return Optional.empty();
		}
		return result;
	}
}
