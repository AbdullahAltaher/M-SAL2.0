package com.abdullah.msal2.banksms;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import com.abdullah.msal2.expenses.EntryDtos;
import com.abdullah.msal2.expenses.EntryDtos.EntryResponse;

/**
 * SRV-011 requests and responses (BANK-SMS.md 4.3 and 4.5, API.md SRV-011).
 */
public final class BankSmsDtos {

	private BankSmsDtos() {
	}

	// ── The shortcut ────────────────────────────────────────────

	/** The message as the iPhone received it. */
	public record IngestRequest(@NotNull @Size(max = IngestLimits.MAX_TEXT) String text) {
	}

	public enum IngestStatus {
		PENDING, DUPLICATE, IGNORED
	}

	/** Always 200: the shortcut shows {@code message} as a notification (B-08). */
	public record IngestResponse(IngestStatus status, String message) {
	}

	public static final class IngestLimits {

		/** The body limit of the ingest endpoint (BANK-SMS.md 4.3). */
		public static final int MAX_BODY = 2048;
		public static final int MAX_TEXT = 1500;

		private IngestLimits() {
		}
	}

	// ── Review ──────────────────────────────────────────────────

	/**
	 * @param categoryId   the suggested category, or null when the user must pick one
	 * @param askEachTime  the merchant is one whose category is picked every time (B-15)
	 * @param smsText      the bank's message exactly as it came (B-03)
	 */
	public record PendingEntryResponse(UUID id, UUID accountId, BigDecimal amount, String merchant, UUID categoryId,
			boolean askEachTime, Instant receivedAt, LocalDate entryDate, String smsText) {
	}

	/**
	 * @param remember  add the merchant's name as a word of this category (B-16)
	 * @param detail    optional: what it was for, under the description (DESIGN.md D-60)
	 * @param entryDate another day than the one the message arrived, such as yesterday for a payment
	 *                  after midnight (B-21); null keeps the day it arrived
	 */
	public record ApproveRequest(UUID categoryId, @Size(max = 200) String name,
			@Size(max = EntryDtos.MAX_DETAIL) String detail, Boolean remember, String entryDate) {
	}

	// ── The bank's balance (B-24) ───────────────────────────────

	/**
	 * The app against the bank for an account.
	 *
	 * @param app  what the app holds as the bank would: what is left in the open cycle, less the
	 *             messages waiting for review and the accepted difference
	 * @param diff app − bank: positive when the bank holds less (expenses are missing), negative
	 *             when it holds more (income is missing)
	 * @param cycleStart the open cycle's first day: the earliest day "سجّل الفرق" accepts
	 */
	public record BankBalanceResponse(BigDecimal bank, BigDecimal app, BigDecimal diff, LocalDate cycleStart) {

		static BankBalanceResponse of(BalanceCheck.Result r) {
			return new BankBalanceResponse(r.bank(), r.app(), r.diff(), r.cycleStart());
		}
	}

	/** One operation of the difference ("سجّل الفرق"): an expense, or income when the bank holds more. */
	public record SettleLine(String amount, UUID categoryId, @Size(max = 200) String name, String entryDate) {
	}

	/**
	 * @param diff  the difference the user saw; refused if it changed since (SRV-011-E005)
	 * @param lines the operations, whose amounts add up to the difference, or less to leave the rest for later
	 */
	public record SettleRequest(String diff, @NotNull @Size(min = 1, max = 20) List<@Valid SettleLine> lines) {
	}

	/** "تخطَّ": accepts the difference the user saw. */
	public record SkipRequest(String diff) {
	}

	/** Is the accepted difference that seems to have left the bank still there (B-26)? */
	public record GoneAnswerRequest(@NotNull Boolean stillThere) {
	}

	/** @param balance the difference now, or null when the app matches the bank */
	public record GoneAnswerResponse(BankBalanceResponse balance) {
	}

	/** @param balance the difference left, or null when the app matches the bank */
	public record SettleResponse(List<EntryResponse> entries, BankBalanceResponse balance) {
	}

	// ── Settings ────────────────────────────────────────────────

	public record LinkResponse(String suffix, UUID accountId, String accountName, boolean archived, UUID budgetId,
			String budgetName) {
	}

	/** The active token without the token itself: its last 4 characters and when it was last used. */
	public record TokenStatus(String hint, Instant createdAt, Instant lastUsedAt) {
	}

	/** @param categoryId null = "اختر الفئة كل مرة" (B-15) */
	public record KeywordResponse(UUID id, UUID budgetId, String keyword, UUID categoryId) {
	}

	/** @param token null when there is no active token */
	public record SettingsResponse(List<LinkResponse> links, TokenStatus token, List<KeywordResponse> keywords) {
	}

	public record LinkRequest(@NotNull UUID accountId) {
	}

	/** Shown once, then only its hint (B-19). */
	public record NewTokenResponse(String token, String hint, Instant createdAt) {
	}

	public record KeywordRequest(@Size(max = 200) String keyword, UUID categoryId) {
	}
}
