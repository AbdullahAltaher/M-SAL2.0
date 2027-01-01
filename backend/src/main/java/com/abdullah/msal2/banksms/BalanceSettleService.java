package com.abdullah.msal2.banksms;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.abdullah.msal2.banksms.BalanceCheck.SkipState;
import com.abdullah.msal2.banksms.BankSmsDtos.BankBalanceResponse;
import com.abdullah.msal2.banksms.BankSmsDtos.SettleLine;
import com.abdullah.msal2.banksms.BankSmsDtos.SettleRequest;
import com.abdullah.msal2.banksms.BankSmsDtos.SettleResponse;
import com.abdullah.msal2.cycles.CycleData;
import com.abdullah.msal2.cycles.Ledger;
import com.abdullah.msal2.cycles.LedgerService;
import com.abdullah.msal2.expenses.EntryDtos.CreateEntryRequest;
import com.abdullah.msal2.expenses.EntryDtos.EntryResponse;
import com.abdullah.msal2.expenses.EntryService;
import com.abdullah.msal2.system.audit.AuditAction;
import com.abdullah.msal2.system.audit.AuditService;
import com.abdullah.msal2.system.error.ApiException;
import com.abdullah.msal2.system.error.ErrorCode;
import com.abdullah.msal2.system.money.Money;
import com.abdullah.msal2.system.web.Inputs;

/**
 * What the user does with a difference from the bank (BANK-SMS.md B-24): "سجّل الفرق" records it
 * as one or more operations (a fee abroad, a charity box, another fee), all at once; "تخطَّ"
 * accepts it for the open cycle. Both are refused if the difference changed since the user saw it.
 * And what the user says when an accepted difference seems to have left the bank (B-26).
 */
@Service
public class BalanceSettleService {

	private final BankBalances balances;
	private final LedgerService ledgers;
	private final EntryService entries;
	private final SmsLinks links;
	private final AuditService audit;

	public BalanceSettleService(BankBalances balances, LedgerService ledgers, EntryService entries, SmsLinks links,
			AuditService audit) {
		this.balances = balances;
		this.ledgers = ledgers;
		this.entries = entries;
		this.links = links;
		this.audit = audit;
	}

	/**
	 * Each line becomes an entry exactly as {@code POST /entries} makes it: an expense when the bank
	 * holds less, income when it holds more. The amounts add up to the difference or less: what is
	 * not known yet stays as the difference, to record later (B-25). Each day is in the open cycle,
	 * by today, so the difference goes down by exactly what was recorded.
	 */
	@Transactional
	public SettleResponse settle(UUID userId, UUID accountId, SettleRequest request, LocalDate today) {
		links.lock(userId, accountId);
		Ledger ledger = ledgers.load(userId, accountId);
		BalanceCheck.Result check = current(userId, ledger, request.diff(), today);
		LocalDate cycleStart = ledger.cycles().stream().filter(c -> c.id().equals(check.cycleId())).findFirst()
				.orElseThrow().startDate();

		List<BigDecimal> amounts = new ArrayList<>();
		for (SettleLine line : request.lines()) {
			amounts.add(Inputs.entryAmount(line.amount()));
			LocalDate date = Inputs.date(line.entryDate(), ErrorCode.SRV_001_E004);
			if (date.isBefore(cycleStart) || date.isAfter(today)) {
				throw new ApiException(ErrorCode.SRV_011_E007);
			}
		}
		if (Money.sum(amounts).compareTo(check.diff().abs()) > 0) {
			throw new ApiException(ErrorCode.SRV_011_E006);
		}

		String type = check.diff().signum() > 0 ? "EXPENSE" : "INCOME";
		UUID budgetId = ledger.account().getBudgetId();
		List<EntryResponse> made = new ArrayList<>();
		for (int i = 0; i < request.lines().size(); i++) {
			SettleLine line = request.lines().get(i);
			made.add(entries.create(userId, budgetId, new CreateEntryRequest(type, amounts.get(i).toPlainString(),
					line.name(), null, line.categoryId(), line.entryDate(), accountId)));
		}
		BankBalanceResponse left = balances.refresh(userId, accountId, today).map(BankBalanceResponse::of).orElse(null);
		return new SettleResponse(made, left);
	}

	/** "تخطَّ": the difference is accepted in this cycle, so it does not come back with the next message. */
	@Transactional
	public void skip(UUID userId, UUID accountId, String diff, LocalDate today) {
		links.lock(userId, accountId);
		BalanceCheck.Result check = current(userId, ledgers.load(userId, accountId), diff, today);
		BigDecimal offset = Money.round(check.real());
		links.saveOffset(userId, accountId, offset, check.cycleId());
		audit.record(userId, AuditAction.UPDATE, "bank_balance", accountId,
				BankBalances.kept(check.accepted(), check.state()), BankBalances.kept(offset, SkipState.AUTO));
		balances.refresh(userId, accountId, today);
	}

	/**
	 * The user's answer when an accepted difference seems to have left the bank (B-26): right, and it
	 * is forgotten; or it is still there, and it counts again until the two differ by exactly it, a
	 * new "تخطَّ" or a new cycle.
	 *
	 * @return the difference now, or null when they match or there is no balance to compare yet
	 */
	@Transactional
	public BankBalanceResponse answerGone(UUID userId, UUID accountId, boolean stillThere, LocalDate today) {
		links.lock(userId, accountId);
		UUID open = BalanceCheck.openCycle(ledgers.load(userId, accountId).cycles(), today).map(CycleData::id).orElse(null);
		BigDecimal gone = links.balanceOf(userId, accountId).map(b -> b.gone(open))
				.orElseThrow(() -> new ApiException(ErrorCode.SRV_011_E005));
		if (stillThere) {
			links.saveState(userId, accountId, SkipState.HELD);
		}
		else {
			links.saveOffset(userId, accountId, Money.ZERO, null);
		}
		audit.record(userId, AuditAction.UPDATE, "bank_balance", accountId, BankBalances.kept(gone, SkipState.GONE),
				stillThere ? BankBalances.kept(gone, SkipState.HELD) : BankBalances.kept(Money.ZERO, SkipState.AUTO));
		return balances.refresh(userId, accountId, today).map(BankBalanceResponse::of).orElse(null);
	}

	/** The difference now, which must be the one the user saw. */
	private BalanceCheck.Result current(UUID userId, Ledger ledger, String seen, LocalDate today) {
		BalanceCheck.Result check = balances.check(userId, ledger, today).filter(r -> !r.matches())
				.orElseThrow(() -> new ApiException(ErrorCode.SRV_011_E005));
		BigDecimal expected;
		try {
			expected = seen == null ? null : Money.round(new BigDecimal(seen.trim()));
		}
		catch (NumberFormatException e) {
			expected = null;
		}
		if (expected == null || expected.compareTo(check.diff()) != 0) {
			throw new ApiException(ErrorCode.SRV_011_E005);
		}
		return check;
	}
}
