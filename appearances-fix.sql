-- Sunshine Tour: two fixes so all-time appearances match the rounds recorded.
-- Paste into Supabase > SQL Editor and press Run. It is safe to run again.
--
-- 1. The 2019 round history has Tony Walker as plain "Walker" and Rob White as plain "White",
--    so their rounds were split from Walker,T and White,R.
-- 2. The 27 December 2019 round (2020 season) wasn't counted in the All Time Appearances sheet.
--    Munro's was fixed in munro-fix.sql; this adds it for the other 18 Tourists who played.
-- 3. Greatley,J played 21 times in 2016, not 13.

update history_rounds set player = 'Walker,T' where player = 'Walker';
update history_rounds set player = 'White,R'  where player = 'White';

update season_appearances a set apps = v.apps from (values
  ('Agate', 21),
  ('Barter', 22),
  ('Beggs', 17),
  ('Bettesworth', 23),
  ('Black', 24),
  ('Dance', 29),
  ('Fourmy', 23),
  ('Gurung,D', 24),
  ('Harrild', 27),
  ('Harris,D', 12),
  ('Hicketts', 14),
  ('Holton', 6),
  ('Middlehurst', 9),
  ('Murphy', 26),
  ('Spinks', 15),
  ('Sutton', 22),
  ('Trimby', 29),
  ('Walker,T', 24)
) as v(player, apps) where a.player = v.player and a.season = 2020;

update season_appearances set apps = 21 where player = 'Greatley,J' and season = 2016;
