-- Sunshine Tour: the night-before email and WhatsApp, and the weekly skins shot allowance.
-- Paste into Supabase > SQL Editor and press Run, once. It is safe to run more than once.
-- (The same lines are in schema.sql, so a fresh setup gets them too.)

-- Skins shot allowance for the week: 'full' (full handicap), 'one' (at most one shot a hole)
-- or 'gross' (no shots). Individual scores and the team game are always full handicap.
alter table events add column if not exists skins_shots text not null default 'full';
-- The organiser's own lines for the send-out: {"intro": "...", "game_note": "...", "pace": true}
alter table events add column if not exists sendout jsonb;
