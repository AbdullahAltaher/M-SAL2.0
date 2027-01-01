-- V12__add_entry_detail.sql: an optional detail under an entry's description (DESIGN.md D-60).
-- Bills that all come from one place ("فواتير Apple") each say what they were for ("Insta Plus").
-- Empty when there is none, as for every entry before this column.

alter table entries add column detail text not null default '';
