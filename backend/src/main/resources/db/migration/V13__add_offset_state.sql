-- V13__add_offset_state.sql: what happened to a difference accepted with "تخطَّ" (docs/BANK-SMS.md B-26).
-- It is money, and it can leave the bank by itself. The app decides that once, when the bank's side
-- moves, and keeps the decision, so the same figures never read one way and then the other.
--   AUTO: counted, and watched
--   GONE: it seems to have left the bank: not counted, and the user is told
--   HELD: the user said it is still there: counted, and not decided again

alter table sms_account_links
    add column offset_state varchar(4) not null default 'AUTO'
        constraint ck_sms_account_links_offset_state check (offset_state in ('AUTO', 'GONE', 'HELD'));
