package com.abdullah.msal2.banksms;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.abdullah.msal2.banksms.BalanceCheck.SkipState;
import com.abdullah.msal2.banksms.BankSmsDtos.BankBalanceResponse;
import com.abdullah.msal2.cycles.CycleData;
import com.abdullah.msal2.cycles.Ledger;
import com.abdullah.msal2.cycles.LedgerService;
import com.abdullah.msal2.system.audit.AuditAction;
import com.abdullah.msal2.system.audit.AuditService;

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
	private final AuditService audit;

	public BankBalances(SmsLinks links, PendingEntries pending, LedgerService ledgers, AuditService audit) {
		this.links = links;
		this.pending = pending;
		this.ledgers = ledgers;
		this.audit = audit;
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
		links.lock(userId, accountId);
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

	/**
	 * For home.
	 *
	 * @param balance     the difference to show above the account card, or null when they match
	 * @param skippedGone the accepted difference that seems to have left the bank, until the user
	 *                    says if that is right, or null (B-26)
	 */
	public record Shown(BankBalanceResponse balance, BigDecimal skippedGone) {
	}

	public Shown shown(UUID userId, Ledger ledger, LocalDate today) {
		UUID open = BalanceCheck.openCycle(ledger.cycles(), today).map(CycleData::id).orElse(null);
		return new Shown(check(userId, ledger, today).filter(r -> !r.matches()).map(BankBalanceResponse::of).orElse(null),
				links.balanceOf(userId, ledger.account().getId()).map(b -> b.gone(open)).orElse(null));
	}

	/**
	 * After a change in the app (a message approved, "سجّل الفرق", "تخطَّ"): returns the difference that
	 * is left, if any, and clears the balance once the app matches the bank with no message of the
	 * account waiting for review. While one waits, the balance stays: "تجاهل" on it makes a
	 * difference (B-24).
	 */
	@Transactional
	public Optional<BalanceCheck.Result> refresh(UUID userId, UUID accountId, LocalDate today) {
		return refresh(userId, accountId, today, false, null);
	}

	/**
	 * After the bank's side moved: a message came, or one was ignored. The same, and an accepted
	 * difference that left the bank is found here ({@link BalanceCheck#next}, B-26).
	 *
	 * @param ignored the amount of the ignored message when it is known to be in the balance, or null
	 */
	@Transactional
	public Optional<BalanceCheck.Result> bankMoved(UUID userId, UUID accountId, LocalDate today, BigDecimal ignored) {
		return refresh(userId, accountId, today, true, ignored);
	}

	/**
	 * After an entry or a cycle is changed by hand: only what became of the accepted difference, so
	 * it does not come back after the app and the bank were equal (B-26). Nothing is read but the
	 * link when no difference is accepted, which is nearly always.
	 */
	@Transactional
	public void changedByHand(UUID userId, UUID accountId, LocalDate today) {
		boolean watched = links.balanceOf(userId, accountId)
				.filter(b -> b.bank() != null && b.offset().signum() != 0).isPresent();
		if (watched) {
			links.lock(userId, accountId);
			check(userId, ledgers.load(userId, accountId), today).ifPresent(r -> decide(userId, accountId, r, false, null));
		}
	}

	private Optional<BalanceCheck.Result> refresh(UUID userId, UUID accountId, LocalDate today, boolean bankMoved,
			BigDecimal ignored) {
		links.lock(userId, accountId);
		Optional<BalanceCheck.Result> result = check(userId, ledgers.load(userId, accountId), today)
				.map(r -> decide(userId, accountId, r, bankMoved, ignored));
		if (result.isPresent() && result.get().matches()) {
			if (pending.ofAccount(accountId).isEmpty()) {
				links.clearBalance(userId, accountId);
			}
			return Optional.empty();
		}
		return result;
	}

	private BalanceCheck.Result decide(UUID userId, UUID accountId, BalanceCheck.Result r, boolean bankMoved,
			BigDecimal ignored) {
		SkipState next = BalanceCheck.next(r, bankMoved, ignored);
		if (next == r.state()) {
			return r;
		}
		links.saveState(userId, accountId, next);
		audit.record(userId, AuditAction.UPDATE, "bank_balance", accountId, kept(r.accepted(), r.state()),
				kept(r.accepted(), next));
		return r.in(next);
	}

	/** The accepted difference as {@code audit_log} keeps it. */
	static Map<String, Object> kept(BigDecimal offset, SkipState state) {
		return Map.of("offset", offset, "state", state);
	}
}
