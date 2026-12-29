package com.abdullah.msal2.banksms;

import static com.abdullah.msal2.banksms.FakeSms.debit;
import static com.abdullah.msal2.banksms.FakeSms.debitLeaving;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import com.abdullah.msal2.IntegrationTest;

import tools.jackson.databind.JsonNode;

/**
 * The bank's balance against the app (BANK-SMS.md B-24) in the situations around it: past cycles
 * changed, a new salary, pasted messages old and new, several accounts, a message with no balance.
 * "Now" is 2026-11-11. The October cycle holds 2000.00 and the November one 3000.00, so before any
 * message the bank holds 3000.00. All messages are made up.
 */
class BankBalanceScenariosTest extends IntegrationTest {

	// ── Helpers ─────────────────────────────────────────────────

	private String token;

	private TestUser ready(boolean october) throws Exception {
		TestUser user = signUp("sara");
		if (october) {
			cycle(user, accountOf(user), "2026-10-01", "2000");
		}
		cycle(user, accountOf(user), "2026-11-01", "3000");
		send(user, put("/api/v1/sms/links/" + FakeSms.SUFFIX), Map.of("accountId", accountOf(user)))
				.andExpect(status().isNoContent());
		token = json(call(user, post("/api/v1/sms/token")).andExpect(status().isCreated())).get("token").asString();
		return user;
	}

	private JsonNode cycle(TestUser user, String accountId, String start, String allowance) throws Exception {
		return json(send(user, post("/api/v1/accounts/" + accountId + "/cycles"),
				Map.of("startDate", start, "allowance", allowance)).andExpect(status().isCreated()));
	}

	private ResultActions shortcut(String text) throws Exception {
		return mvc.perform(post("/api/v1/sms/ingest").header("Authorization", "Bearer " + token)
				.contentType(MediaType.APPLICATION_JSON).content(jsonMapper.writeValueAsString(Map.of("text", text))));
	}

	private ResultActions paste(TestUser user, String text) throws Exception {
		return send(user, post("/api/v1/sms/paste"), Map.of("text", text));
	}

	/** The difference above the account card, or null when none shows. */
	private String diff(TestUser user, String accountId) throws Exception {
		JsonNode b = getJson(user, "/api/v1/accounts/" + accountId + "/home").path("bankBalance");
		return b.isMissingNode() || b.isNull() ? null : b.get("diff").asString();
	}

	private String diff(TestUser user) throws Exception {
		return diff(user, accountOf(user));
	}

	private String pendingId(TestUser user, String merchant) throws Exception {
		for (JsonNode p : getJson(user, "/api/v1/budgets/" + budgetOf(user) + "/pending-entries")) {
			if (p.get("merchant").asString().equals(merchant)) {
				return p.get("id").asString();
			}
		}
		throw new AssertionError("No pending entry for " + merchant);
	}

	private JsonNode approve(TestUser user, String merchant, String date) throws Exception {
		Map<String, Object> body = new HashMap<>(Map.of("categoryId", categoryOf(user, "cat_food"), "name", "x"));
		if (date != null) {
			body.put("entryDate", date);
		}
		return json(send(user, post("/api/v1/pending-entries/" + pendingId(user, merchant) + "/approve"), body)
				.andExpect(status().isCreated()));
	}

	private JsonNode expense(TestUser user, String accountId, String amount, String date) throws Exception {
		return json(send(user, post("/api/v1/budgets/" + budgetOf(user) + "/entries"), Map.of("type", "EXPENSE",
				"amount", amount, "name", "يدوي", "categoryId", categoryOf(user, "cat_food"), "entryDate", date,
				"accountId", accountId)).andExpect(status().isCreated()));
	}

	private String kept(TestUser user) {
		return jdbc.queryForObject("select max(bank_balance)::text from msal.sms_account_links where user_id = ?",
				String.class, user.id());
	}

	// ── Past cycles ─────────────────────────────────────────────

	@Test
	void changesInAPastCycleDoNotTouchTheDifference() throws Exception {
		TestUser user = ready(true);
		// 12.00 waiting, so the balance is kept: bank 2988.00 = app
		shortcut(debitLeaving("12.00", "BLUE FALCON CAFE", "2988.00"));
		assertThat(diff(user)).isNull();

		JsonNode old = expense(user, accountOf(user), "50.00", "2026-10-15");
		assertThat(diff(user)).isNull();
		send(user, patch("/api/v1/entries/" + old.get("id").asString()),
				Map.of("amount", "70.00", "version", old.get("version").asInt())).andExpect(status().isOk());
		assertThat(diff(user)).isNull();
		call(user, delete("/api/v1/entries/" + old.get("id").asString())).andExpect(status().isNoContent());
		assertThat(diff(user)).isNull();

		// October's allowance changed: still nothing in November
		JsonNode cycles = getJson(user, "/api/v1/accounts/" + accountOf(user) + "/cycles").get("cycles");
		JsonNode october = cycles.get(0).get("startDate").asString().equals("2026-10-01") ? cycles.get(0) : cycles.get(1);
		send(user, patch("/api/v1/salary-cycles/" + october.get("id").asString()),
				Map.of("allowance", "2500", "version", october.get("version").asInt())).andExpect(status().isOk());
		assertThat(diff(user)).isNull();
	}

	@Test
	void anEntryMovedIntoTheOpenCycleShowsAsADifference() throws Exception {
		TestUser user = ready(true);
		shortcut(debitLeaving("12.00", "BLUE FALCON CAFE", "2988.00"));
		JsonNode old = expense(user, accountOf(user), "50.00", "2026-10-15");

		// Now counted in November, but the bank paid it in October: the app holds 50.00 less
		send(user, patch("/api/v1/entries/" + old.get("id").asString()),
				Map.of("entryDate", "2026-11-05", "version", old.get("version").asInt())).andExpect(status().isOk());
		assertThat(diff(user)).isEqualTo("-50.00");
	}

	@Test
	void entriesAfterTodayAndDeletedOnesComeAndGoLive() throws Exception {
		TestUser user = ready(false);
		shortcut(debitLeaving("12.00", "BLUE FALCON CAFE", "2988.00"));

		expense(user, accountOf(user), "100.00", "2026-11-20");
		assertThat(diff(user)).isNull();

		JsonNode now = expense(user, accountOf(user), "8.00", "2026-11-11");
		assertThat(diff(user)).isEqualTo("-8.00");
		call(user, delete("/api/v1/entries/" + now.get("id").asString())).andExpect(status().isNoContent());
		assertThat(diff(user)).isNull();
		call(user, post("/api/v1/entries/" + now.get("id").asString() + "/restore")).andExpect(status().isOk());
		assertThat(diff(user)).isEqualTo("-8.00");
	}

	// ── A new salary, or the open cycle deleted ─────────────────

	@Test
	void aNewCycleStartsWithNothingToCompare() throws Exception {
		TestUser user = ready(false);
		// 3.00 of fees not recorded
		shortcut(debitLeaving("12.00", "BLUE FALCON CAFE", "2985.00"));
		approve(user, "BLUE FALCON CAFE", "2026-11-10");
		assertThat(diff(user)).isEqualTo("3.00");

		// The salary: the new cycle holds what the bank holds now. The old balance means nothing in it
		cycle(user, accountOf(user), "2026-11-11", "7985.00");
		assertThat(diff(user)).isNull();
		shortcut(debitLeaving("10.00", "SAND KIOSK", "7975.00"))
				.andExpect(jsonPath("$.message").value("طلب جديد: 10.00 د.إ · اختر الفئة"));
		assertThat(diff(user)).isNull();
	}

	@Test
	void anExpenseOfTheSalaryDayRecordedBeforeTheSalaryShows() throws Exception {
		TestUser user = ready(false);
		shortcut(debitLeaving("12.00", "BLUE FALCON CAFE", "2988.00"));
		approve(user, "BLUE FALCON CAFE", null);

		// The salary on the same day, with what the bank holds: the 12.00 of today is now in the new
		// cycle too, though the bank paid it before. The app holds 12.00 less than the bank, and says so
		cycle(user, accountOf(user), "2026-11-11", "7988.00");
		shortcut(debitLeaving("10.00", "SAND KIOSK", "7978.00"))
				.andExpect(jsonPath("$.message").value("طلب جديد: 10.00 د.إ · اختر الفئة\nالبنك أكثر من التطبيق بـ 12.00 د.إ"));
	}

	@Test
	void deletingTheOpenCycleLeavesNothingToCompare() throws Exception {
		TestUser user = ready(true);
		JsonNode cycles = getJson(user, "/api/v1/accounts/" + accountOf(user) + "/cycles").get("cycles");
		shortcut(debitLeaving("12.00", "BLUE FALCON CAFE", "2988.00"));
		assertThat(diff(user)).isNull();

		JsonNode november = cycles.get(0).get("startDate").asString().equals("2026-11-01") ? cycles.get(0) : cycles.get(1);
		call(user, delete("/api/v1/salary-cycles/" + november.get("id").asString())).andExpect(status().isNoContent());
		// October is open again, with 2000.00: compared with November's bank it would be nonsense
		assertThat(diff(user)).isNull();
	}

	// ── Pasted messages ─────────────────────────────────────────

	@Test
	void theLatestMessagePastedAfterAMissedShortcutMovesTheBalance() throws Exception {
		TestUser user = ready(false);
		shortcut(debitLeaving("5.00", "SAND KIOSK", "2995.00"));
		// the next one missed the shortcut (no connection), and is pasted
		paste(user, debitLeaving("12.00", "BLUE FALCON CAFE", "2983.00"))
				.andExpect(jsonPath("$.message").value("طلب جديد: 12.00 د.إ · اختر الفئة"));
		assertThat(kept(user)).isEqualTo("2983.00");
		assertThat(diff(user)).isNull();

		// and a fee before the next message still shows
		shortcut(debitLeaving("1.00", "PALM GROCERY", "2980.00"));
		assertThat(diff(user)).isEqualTo("2.00");
	}

	@Test
	void anOlderMessagePastedLaterDoesNotMoveTheBalanceBack() throws Exception {
		TestUser user = ready(false);
		// 5.00 (→ 2995.00) missed the shortcut, then 12.00 (→ 2983.00) came
		shortcut(debitLeaving("12.00", "BLUE FALCON CAFE", "2983.00"));
		assertThat(diff(user)).isEqualTo("5.00");

		paste(user, debitLeaving("5.00", "SAND KIOSK", "2995.00"));
		assertThat(kept(user)).isEqualTo("2983.00");
		assertThat(diff(user)).isNull();
		approve(user, "SAND KIOSK", null);
		approve(user, "BLUE FALCON CAFE", null);
		assertThat(diff(user)).isNull();
		assertThat(kept(user)).isNull();
	}

	@Test
	void aMessageOfAPastCyclePastedNowGoesBackToItsDay() throws Exception {
		TestUser user = ready(true);
		shortcut(debitLeaving("12.00", "BLUE FALCON CAFE", "2988.00"));

		// found in the messages: 20.00 on 2026-10-20, long before the balance kept
		paste(user, debitLeaving("20.00", "OLD BOOKSHOP", "1500.00"));
		assertThat(kept(user)).isEqualTo("2988.00");
		assertThat(diff(user)).isNull();

		JsonNode entry = approve(user, "OLD BOOKSHOP", "2026-10-20");
		assertThat(entry.get("entryDate").asString()).isEqualTo("2026-10-20");
		assertThat(diff(user)).isNull();
	}

	@Test
	void anOldMessageApprovedOnTodayIsCountedTwiceAndShows() throws Exception {
		TestUser user = ready(true);
		shortcut(debitLeaving("12.00", "BLUE FALCON CAFE", "2988.00"));
		paste(user, debitLeaving("20.00", "OLD BOOKSHOP", "1500.00"));

		// on today it counts in November, though the bank paid it in October
		approve(user, "OLD BOOKSHOP", null);
		assertThat(diff(user)).isEqualTo("-20.00");
	}

	@Test
	void aPastedMessageWithNothingKeptComparesNothing() throws Exception {
		TestUser user = ready(false);
		paste(user, debitLeaving("12.00", "BLUE FALCON CAFE", "2000.00"))
				.andExpect(jsonPath("$.message").value("طلب جديد: 12.00 د.إ · اختر الفئة"));
		assertThat(kept(user)).isNull();
		assertThat(diff(user)).isNull();
	}

	@Test
	void theSameMessagePastedAgainChangesNothing() throws Exception {
		TestUser user = ready(false);
		String text = debitLeaving("12.00", "BLUE FALCON CAFE", "2985.00");
		shortcut(text);
		paste(user, text).andExpect(jsonPath("$.status").value("DUPLICATE"));
		assertThat(diff(user)).isEqualTo("3.00");
		assertThat(kept(user)).isEqualTo("2985.00");
	}

	// ── Messages without a balance, other accounts, links ───────

	@Test
	void aDebitWithoutABalanceWaitsWithoutAFalseDifference() throws Exception {
		TestUser user = ready(false);
		shortcut(debitLeaving("5.00", "SAND KIOSK", "2995.00"));
		shortcut(debitLeaving("12.00", "BLUE FALCON CAFE", "not shown"));
		// its debit is not in the balance kept: nothing is compared while it waits
		assertThat(diff(user)).isNull();
	}

	@Test
	void eachAccountHasItsOwnBank() throws Exception {
		TestUser user = ready(false);
		String savings = json(send(user, post("/api/v1/budgets/" + budgetOf(user) + "/accounts"), Map.of("name", "ثاني"))
				.andExpect(status().isCreated())).get("id").asString();
		cycle(user, savings, "2026-11-01", "500");
		send(user, put("/api/v1/sms/links/654"), Map.of("accountId", savings)).andExpect(status().isNoContent());

		shortcut(debit("12.00", "654", "BLUE FALCON CAFE", "Du bai", "480.00"))
				.andExpect(jsonPath("$.message").value("طلب جديد: 12.00 د.إ · اختر الفئة\nالبنك أقل من التطبيق بـ 8.00 د.إ"));
		assertThat(diff(user, savings)).isEqualTo("8.00");
		assertThat(diff(user)).isNull();

		shortcut(debitLeaving("1.00", "SAND KIOSK", "2999.00"));
		assertThat(diff(user)).isNull();
		assertThat(diff(user, savings)).isEqualTo("8.00");
	}

	@Test
	void twoBankAccountsInOneAccountAreNotCompared() throws Exception {
		TestUser user = ready(false);
		send(user, put("/api/v1/sms/links/654"), Map.of("accountId", accountOf(user))).andExpect(status().isNoContent());
		shortcut(debitLeaving("12.00", "BLUE FALCON CAFE", "2985.00"))
				.andExpect(jsonPath("$.message").value("طلب جديد: 12.00 د.إ · اختر الفئة"));
		shortcut(debit("1.00", "654", "SAND KIOSK", "Du bai", "50.00"));
		assertThat(diff(user)).isNull();
	}

	@Test
	void unlinkingOrRelinkingForgetsTheBalance() throws Exception {
		TestUser user = ready(false);
		shortcut(debitLeaving("12.00", "BLUE FALCON CAFE", "2985.00"));
		assertThat(diff(user)).isEqualTo("3.00");

		send(user, put("/api/v1/sms/links/" + FakeSms.SUFFIX), Map.of("accountId", accountOf(user)))
				.andExpect(status().isNoContent());
		assertThat(diff(user)).isNull();
		shortcut(debitLeaving("1.00", "SAND KIOSK", "2984.00"));
		assertThat(diff(user)).isEqualTo("3.00");

		call(user, delete("/api/v1/sms/links/" + FakeSms.SUFFIX)).andExpect(status().isNoContent());
		assertThat(diff(user)).isNull();
	}

	@Test
	void aSkippedDifferenceDoesNotFollowIntoANewCycle() throws Exception {
		TestUser user = ready(false);
		shortcut(debitLeaving("12.00", "BLUE FALCON CAFE", "2985.00"));
		send(user, post("/api/v1/accounts/" + accountOf(user) + "/bank-balance/skip"), Map.of("diff", "3.00"))
				.andExpect(status().isNoContent());
		approve(user, "BLUE FALCON CAFE", "2026-11-10");

		cycle(user, accountOf(user), "2026-11-11", "5000");
		shortcut(debitLeaving("10.00", "SAND KIOSK", "4990.00"))
				.andExpect(jsonPath("$.message").value("طلب جديد: 10.00 د.إ · اختر الفئة"));
		assertThat(diff(user)).isNull();
	}

	// ── A skipped difference that goes away by itself ───────────

	private void skip(TestUser user, String diff) throws Exception {
		send(user, post("/api/v1/accounts/" + accountOf(user) + "/bank-balance/skip"), Map.of("diff", diff))
				.andExpect(status().isNoContent());
	}

	private String offset(TestUser user) {
		return jdbc.queryForObject("select balance_offset::text from msal.sms_account_links where user_id = ?",
				String.class, user.id());
	}

	/** 1000.00 came in with no message, showed with the next debit, and was skipped. App 2988.00, bank 3988.00. */
	private TestUser thousandSkipped() throws Exception {
		TestUser user = ready(false);
		shortcut(debitLeaving("12.00", "BLUE FALCON CAFE", "3988.00")).andExpect(
				jsonPath("$.message").value("طلب جديد: 12.00 د.إ · اختر الفئة\nالبنك أكثر من التطبيق بـ 1,000.00 د.إ"));
		skip(user, "-1000.00");
		assertThat(diff(user)).isNull();
		assertThat(offset(user)).isEqualTo("-1000.00");
		approve(user, "BLUE FALCON CAFE", null);
		return user;
	}

	@Test
	void aSkippedDifferenceThatLeftTheBankDoesNotTurnAround() throws Exception {
		TestUser user = thousandSkipped();
		// while it is still in the bank, the next message shows nothing
		shortcut(debitLeaving("8.00", "SAND KIOSK", "3980.00"))
				.andExpect(jsonPath("$.message").value("طلب جديد: 8.00 د.إ · اختر الفئة"));
		assertThat(offset(user)).isEqualTo("-1000.00");

		// the 1000.00 is withdrawn (that message is ignored, B-20), then a debit: the two are the same
		shortcut(debitLeaving("5.00", "PALM GROCERY", "2975.00"))
				.andExpect(jsonPath("$.message").value("طلب جديد: 5.00 د.إ · اختر الفئة"));
		assertThat(diff(user)).isNull();
		assertThat(offset(user)).isEqualTo("0.00");

		approve(user, "SAND KIOSK", null);
		approve(user, "PALM GROCERY", null);
		assertThat(diff(user)).isNull();
		assertThat(kept(user)).isNull();

		// and it is forgotten: a new difference is measured from zero, either way
		shortcut(debitLeaving("5.00", "NEW SHOP", "2967.00"));
		assertThat(diff(user)).isEqualTo("3.00");
		shortcut(debitLeaving("5.00", "NEXT SHOP", "3962.00"));
		assertThat(diff(user)).isEqualTo("-997.00");
	}

	@Test
	void ignoringTheMessageThatTookTheSkippedAmountOut() throws Exception {
		TestUser user = thousandSkipped();
		// it leaves with a message this time, ignored because it is not to be recorded either
		shortcut(debitLeaving("1000.00", "BIG SHOP", "2988.00"));
		assertThat(diff(user)).isNull();
		call(user, delete("/api/v1/pending-entries/" + pendingId(user, "BIG SHOP"))).andExpect(status().is2xxSuccessful());
		assertThat(diff(user)).isNull();
		assertThat(offset(user)).isEqualTo("0.00");
	}

	@Test
	void whatIsLeftAfterASkippedDifferenceGoesShowsAlone() throws Exception {
		TestUser user = thousandSkipped();
		// 1000.00 withdrawn with a fee of 3.00: only the fee is missing
		shortcut(debitLeaving("5.00", "PALM GROCERY", "2980.00"))
				.andExpect(jsonPath("$.message").value("طلب جديد: 5.00 د.إ · اختر الفئة\nالبنك أقل من التطبيق بـ 3.00 د.إ"));
		JsonNode b = getJson(user, "/api/v1/accounts/" + accountOf(user) + "/home").get("bankBalance");
		assertThat(b.get("app").asString()).isEqualTo("2983.00");
		assertThat(b.get("bank").asString()).isEqualTo("2980.00");

		send(user, post("/api/v1/accounts/" + accountOf(user) + "/bank-balance/settle"), Map.of("diff", "3.00", "lines",
				List.of(Map.of("amount", "3.00", "name", "رسوم", "categoryId", categoryOf(user, "cat_food"), "entryDate",
						"2026-11-11")))).andExpect(status().is2xxSuccessful());
		assertThat(diff(user)).isNull();
		assertThat(offset(user)).isEqualTo("0.00");
	}

	@Test
	void skippingWhatIsLeftReplacesTheOldDifference() throws Exception {
		TestUser user = thousandSkipped();
		shortcut(debitLeaving("5.00", "PALM GROCERY", "2980.00"));
		skip(user, "3.00");
		assertThat(offset(user)).isEqualTo("3.00");
		shortcut(debitLeaving("5.00", "SAND KIOSK", "2975.00"));
		assertThat(diff(user)).isNull();
	}

	@Test
	void partOfASkippedDifferenceLeavingStillShows() throws Exception {
		TestUser user = thousandSkipped();
		// 600.00 of it withdrawn, or an expense with no message: the app cannot know, so it says so
		shortcut(debitLeaving("5.00", "PALM GROCERY", "3383.00"));
		assertThat(diff(user)).isEqualTo("600.00");
		skip(user, "600.00");
		assertThat(offset(user)).isEqualTo("-400.00");
	}

	@Test
	void aMissedMessagePastedLaterKeepsTheSkippedDifference() throws Exception {
		TestUser user = thousandSkipped();
		// 1200.00 missed the shortcut, then 5.00 came: 200.00 more than the skipped 1000.00 is gone
		shortcut(debitLeaving("5.00", "PALM GROCERY", "2783.00"));
		assertThat(diff(user)).isEqualTo("200.00");
		// the 1000.00 is still in the bank after all
		paste(user, debitLeaving("1200.00", "OLD BOOKSHOP", "2788.00"));
		approve(user, "OLD BOOKSHOP", null);
		assertThat(diff(user)).isNull();
		assertThat(offset(user)).isEqualTo("-1000.00");
	}

	@Test
	void aLargeAmountAfterASmallSkippedFeeShowsWhole() throws Exception {
		TestUser user = ready(false);
		shortcut(debitLeaving("12.00", "BLUE FALCON CAFE", "2985.00"));
		skip(user, "3.00");
		// 1000.00 comes in: it is 1000.00, not 997.00 (the fee did not come back)
		shortcut(debitLeaving("5.00", "SAND KIOSK", "3980.00"));
		assertThat(diff(user)).isEqualTo("-1000.00");
		assertThat(offset(user)).isEqualTo("3.00");
	}
}
