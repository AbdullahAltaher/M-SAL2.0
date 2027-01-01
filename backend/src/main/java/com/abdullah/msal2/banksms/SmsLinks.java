package com.abdullah.msal2.banksms;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import com.abdullah.msal2.banksms.BalanceCheck.SkipState;

/**
 * The bank account digits linked to an account of the app ({@code sms_account_links}, V9, B-11),
 * with the latest balance read from the bank's messages and the accepted difference (V11, B-24),
 * and what became of it (V13, B-26).
 */
@Repository
public class SmsLinks {

	public record Link(String suffix, UUID accountId, String accountName, boolean archived, UUID budgetId,
			String budgetName) {
	}

	/**
	 * The bank's side of an account: its latest balance from a message, and the difference the user
	 * accepted with "تخطَّ" in a cycle.
	 *
	 * @param bank          null when there is nothing to compare (none yet, or cleared once matched)
	 * @param cycleId       the cycle open when it came; in another cycle it means nothing
	 * @param offsetCycleId the cycle {@code offset} was accepted in; in another cycle there is none
	 */
	public record Balance(BigDecimal bank, Instant at, UUID cycleId, BigDecimal offset, UUID offsetCycleId,
			SkipState state) {

		/** The difference accepted in this cycle that seems to have left the bank, or null (B-26). */
		BigDecimal gone(UUID openCycleId) {
			return state == SkipState.GONE && offset.signum() != 0 && openCycleId != null
					&& openCycleId.equals(offsetCycleId) ? offset : null;
		}
	}

	private final JdbcTemplate jdbc;

	public SmsLinks(JdbcTemplate jdbc) {
		this.jdbc = jdbc;
	}

	/** The user's links whose budget is not deleted, by digits. */
	public List<Link> of(UUID userId) {
		return jdbc.query("""
				select l.suffix, a.id, a.name, a.is_archived, b.id, b.name
				from msal.sms_account_links l
				join msal.accounts a on a.id = l.account_id
				join msal.budgets b on b.id = a.budget_id and b.deleted_at is null
				where l.user_id = ?
				order by l.suffix
				""", (rs, i) -> new Link(rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3), rs.getBoolean(4),
				rs.getObject(5, UUID.class), rs.getString(6)), userId);
	}

	public Optional<Link> find(UUID userId, String suffix) {
		return of(userId).stream().filter(l -> l.suffix().equals(suffix)).findFirst();
	}

	/** Links the digits to the account, or moves them to it, with nothing to compare yet (B-24). */
	public void save(UUID userId, String suffix, UUID accountId, Instant now) {
		jdbc.update("""
				insert into msal.sms_account_links (user_id, account_id, suffix, created_at) values (?, ?, ?, ?)
				on conflict (user_id, suffix) do update set account_id = excluded.account_id, bank_balance = null,
				    bank_balance_at = null, bank_balance_cycle_id = null, balance_offset = 0, offset_cycle_id = null,
				    offset_state = 'AUTO'
				""", userId, accountId, suffix, Timestamp.from(now));
	}

	/**
	 * Waits until no other change of the account's balance is being saved, and keeps others waiting
	 * until this one is (a message may come while another is approved). Read the balance after it.
	 */
	public void lock(UUID userId, UUID accountId) {
		jdbc.queryForList("select suffix from msal.sms_account_links where user_id = ? and account_id = ? order by suffix for update",
				String.class, userId, accountId);
	}

	/**
	 * The account's balance and its accepted difference. Empty when the account has no link, or
	 * more than one: two bank accounts in one account of the app have no one balance to compare.
	 */
	public Optional<Balance> balanceOf(UUID userId, UUID accountId) {
		List<Balance> balances = jdbc.query("""
				select bank_balance, bank_balance_at, bank_balance_cycle_id, balance_offset, offset_cycle_id, offset_state
				from msal.sms_account_links
				where user_id = ? and account_id = ?
				""", (rs, i) -> {
			Timestamp at = rs.getTimestamp(2);
			return new Balance(rs.getBigDecimal(1), at == null ? null : at.toInstant(), rs.getObject(3, UUID.class),
					rs.getBigDecimal(4), rs.getObject(5, UUID.class), SkipState.valueOf(rs.getString(6)));
		}, userId, accountId);
		return balances.size() == 1 ? Optional.of(balances.getFirst()) : Optional.empty();
	}

	/** The balance after the latest debit of these digits, in the cycle open then (or null). */
	public void saveBalance(UUID userId, String suffix, BigDecimal balance, Instant at, UUID cycleId) {
		jdbc.update("""
				update msal.sms_account_links set bank_balance = ?, bank_balance_at = ?, bank_balance_cycle_id = ?
				where user_id = ? and suffix = ?
				""", balance, Timestamp.from(at), cycleId, userId, suffix);
	}

	/** The app matches the bank: the balance is not kept any longer (B-07, B-24). */
	public void clearBalance(UUID userId, UUID accountId) {
		jdbc.update("""
				update msal.sms_account_links set bank_balance = null, bank_balance_at = null, bank_balance_cycle_id = null
				where user_id = ? and account_id = ? and bank_balance is not null
				""", userId, accountId);
	}

	/** "تخطَّ": the accepted difference of the account in this cycle, on all its links. */
	public void saveOffset(UUID userId, UUID accountId, BigDecimal offset, UUID cycleId) {
		jdbc.update("""
				update msal.sms_account_links set balance_offset = ?, offset_cycle_id = ?, offset_state = 'AUTO'
				where user_id = ? and account_id = ?
				""", offset, cycleId, userId, accountId);
	}

	/** What became of the accepted difference (B-26). */
	public void saveState(UUID userId, UUID accountId, SkipState state) {
		jdbc.update("update msal.sms_account_links set offset_state = ? where user_id = ? and account_id = ?",
				state.name(), userId, accountId);
	}

	public int delete(UUID userId, String suffix) {
		return jdbc.update("delete from msal.sms_account_links where user_id = ? and suffix = ?", userId, suffix);
	}
}
