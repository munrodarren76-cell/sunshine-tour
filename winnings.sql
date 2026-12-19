-- Sunshine Tour: the organiser's winnings page (team game, individual prizes and skins).
-- Paste into Supabase > SQL Editor and press Run, once. It is safe to run more than once.
-- (The same lines are in schema.sql, so a fresh setup gets them too.)

-- The skins draw, prize amounts and extras for an event, saved as the organiser goes.
alter table events add column if not exists winnings jsonb;
-- What each player's winnings were made of: {"team": 3, "prize": 8, "pos": "2nd", "skins": 4, "skin_holes": [7], "other": 0}
alter table results add column if not exists winnings jsonb;
