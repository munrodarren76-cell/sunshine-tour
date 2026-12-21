-- Sunshine Tour: two fixes so all-time appearances match the rounds recorded.
-- Paste into Supabase > SQL Editor and press Run. It is safe to run again.
--
-- 1. The 2019 round history has Tony Walker as plain "Walker" and Rob White as plain "White",
--    so their rounds were split from Walker,T and White,R.
-- 2. (Removed: the 27 Dec 2019 round was a copy of 27 Dec 2018, see season-cleanup.sql.)
-- 3. Greatley,J played 21 times in 2016, not 13.

update history_rounds set player = 'Walker,T' where player = 'Walker';
update history_rounds set player = 'White,R'  where player = 'White';

update season_appearances set apps = 21 where player = 'Greatley,J' and season = 2016;
