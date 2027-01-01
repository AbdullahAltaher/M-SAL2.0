package com.abdullah.msal2.banksms;

import java.math.BigDecimal;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.abdullah.msal2.accounts.Account;
import com.abdullah.msal2.accounts.AccountRepository;
import com.abdullah.msal2.banksms.AdibSmsParser.Debit;
import com.abdullah.msal2.banksms.BankSmsDtos.IngestResponse;
import com.abdullah.msal2.banksms.BankSmsDtos.IngestStatus;
import com.abdullah.msal2.banksms.CategorySuggester.Suggestion;
import com.abdullah.msal2.system.access.CurrentUser;
import com.abdullah.msal2.system.audit.AuditAction;
import com.abdullah.msal2.system.audit.AuditService;
import com.abdullah.msal2.system.time.Today;

/**
 * A message from the shortcut becomes an entry waiting for review, never an entry (B-01,
 * BANK-SMS.md 4.3). The answer is a short Arabic text the shortcut shows as a notification (B-08):
 * the amount, then the place and the category (B-27), then a line when the bank's balance in the
 * message does not match the app (B-24).
 */
@Service
public class SmsIngestService {

	static final String NOT_A_DEBIT = "ليست رسالة خصم";
	static final String NOT_LINKED = "حساب غير مربوط";
	static final String ARCHIVED = "الحساب المربوط مؤرشف";
	static final String DUPLICATE = "وصلت من قبل";
	static final String PICK_CATEGORY = "اختر الفئة";

	private final AccountRepository accounts;
	private final SmsLinks links;
	private final PendingEntries pending;
	private final CategorySuggester suggester;
	private final AuditService audit;
	private final BankBalances balances;
	private final Clock clock;

	public SmsIngestService(AccountRepository accounts, SmsLinks links, PendingEntries pending,
			CategorySuggester suggester, AuditService audit, BankBalances balances, Clock clock) {
		this.accounts = accounts;
		this.links = links;
		this.pending = pending;
		this.suggester = suggester;
		this.audit = audit;
		this.balances = balances;
		this.clock = clock;
	}

	/** @param pasted pasted in the app (B-23), so maybe older than the balance kept (B-24) */
	@Transactional
	public IngestResponse ingest(CurrentUser user, String text, boolean pasted) {
		Optional<Debit> parsed = AdibSmsParser.parse(text);
		if (parsed.isEmpty()) {
			return new IngestResponse(IngestStatus.IGNORED, NOT_A_DEBIT);
		}
		Debit debit = parsed.get();
		// The shortcut already filters by account; the server checks again (B-11)
		Optional<Account> account = links.find(user.id(), debit.suffix())
				.flatMap(l -> accounts.findOwned(l.accountId(), user.id()));
		if (account.isEmpty()) {
			return new IngestResponse(IngestStatus.IGNORED, NOT_LINKED);
		}
		if (account.get().isArchived()) {
			return new IngestResponse(IngestStatus.IGNORED, ARCHIVED);
		}

		UUID budgetId = account.get().getBudgetId();
		Suggestion suggestion = suggester.forBudget(budgetId).apply(debit.merchant());
		Instant now = Instant.now(clock);
		LocalDate today = entryDate(now, user.timeZone());
		BankBalances.Arrival arrival = balances.arrival(user.id(), account.get().getId(), debit, pasted, now, today);
		PendingEntries.Row row = new PendingEntries.Row(UUID.randomUUID(), user.id(), budgetId, account.get().getId(),
				debit.amount(), debit.merchant(), suggestion.category().map(c -> c.getId()).orElse(null), now,
				today, text, SmsTokens.hash(text.strip()), arrival.inBalance());
		if (!pending.insert(row)) {
			return new IngestResponse(IngestStatus.DUPLICATE, DUPLICATE);
		}
		audit.record(user.id(), AuditAction.CREATE, "pending_entry", row.id(), null, row.withoutText());
		String category = suggestion.category().map(c -> c.getName()).orElse(PICK_CATEGORY);
		String message = requestLine(debit.amount(), debit.merchant(), category);

		// The balance after this debit, against the app (B-24)
		balances.keep(user.id(), arrival);
		Optional<BigDecimal> diff = balances.bankMoved(user.id(), account.get().getId(), today, null)
				.map(BalanceCheck.Result::diff);
		return new IngestResponse(IngestStatus.PENDING, diff.map(d -> message + "\n" + diffLine(d)).orElse(message));
	}

	/**
	 * "طلب جديد: 12.00 د.إ", then where it was paid and the category (B-27). The place is in Latin
	 * letters, so it is isolated: a name that ends with a bracket or a number keeps its order.
	 */
	static String requestLine(BigDecimal amount, String merchant, String category) {
		return "طلب جديد: " + amount(amount) + " د.إ\nمن \u2066" + merchant + "\u2069 · " + category;
	}

	/** "البنك أقل من التطبيق بـ 12.00 د.إ", or "أكثر" when the bank holds more (B-24). */
	static String diffLine(BigDecimal diff) {
		return "البنك " + (diff.signum() > 0 ? "أقل" : "أكثر") + " من التطبيق بـ " + amount(diff.abs()) + " د.إ";
	}

	/** The message has no date: it is the day it arrived, in the user's time zone (rule 14). */
	static LocalDate entryDate(Instant receivedAt, String timeZone) {
		return Today.of(receivedAt, timeZone);
	}

	/** {@code 1250.5 → "1,250.50"}. */
	static String amount(BigDecimal value) {
		return new DecimalFormat("#,##0.00", DecimalFormatSymbols.getInstance(Locale.ROOT)).format(value);
	}
}
