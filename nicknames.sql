-- Sunshine Tour: player nicknames for the write-ups.
-- Paste into Supabase > SQL Editor and press Run, once. It is safe to run more than once.
-- (The same line is in schema.sql, so a fresh setup gets it too.)

-- Used only in the write-ups. Scores, results and handicaps always use the official name.
alter table players add column if not exists nickname text;
