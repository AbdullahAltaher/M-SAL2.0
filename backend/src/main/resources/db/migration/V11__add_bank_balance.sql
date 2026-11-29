-- V11__add_bank_balance.sql: comparing the bank's balance with the app (docs/BANK-SMS.md B-24).
-- A debit message ends with the balance after it ("Avl Bal is AED ..."). The latest one is kept on
-- the link for a while, like the message itself (B-07), and cleared once the app matches the bank.
-- It belongs to the cycle open when it came: after a new salary (or the open cycle deleted) it
-- means nothing, and nothing is compared until the next message.
-- "تخطَّ" accepts the difference of the moment: it is kept as an offset for the open cycle only.

alter table sms_account_links
    add column bank_balance           numeric(12,2),
    add column bank_balance_at        timestamptz,
    add column bank_balance_cycle_id  uuid,          -- the open cycle when it came; another cycle = nothing to compare
    add column balance_offset         numeric(12,2) not null default 0,
    add column offset_cycle_id        uuid;          -- the open cycle the offset was accepted in; another cycle = no offset

-- A pasted message (B-23) may be older than the balance kept, or newer: only when its figures follow
-- the kept balance exactly is it known to be the latest. Otherwise its debit is not known to be in
-- the balance, and nothing is compared while it waits for review.
alter table pending_entries
    add column in_bank_balance boolean not null default true;
