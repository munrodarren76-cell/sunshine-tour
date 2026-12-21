-- Sunshine Tour: undo the 27 Dec 2019 mix-up.
-- Paste into Supabase > SQL Editor and press Run. It is safe to run again.
--
-- The original round history had the 27 Dec 2018 round (first of the 2019 season, from the 2019 sheet)
-- a second time, dated 27 Dec 2019. No round was played on 27 Dec 2019: the 2020 sheet starts on 23 Dec.
-- That copy made 2020 look one short in the appearances, so appearances-fix.sql and munro-fix.sql added
-- a 2020 appearance that never happened. This puts the All Time Appearances sheet's 2020 figures back.

-- 1. Remove the copy (20 cards, all identical to 27 Dec 2018).
delete from history_rounds where round_date = '2019-12-27';

-- 2. 2020 appearances back to the sheet's figures.
update season_appearances a set apps = v.apps from (values
  ('Agate', 20), ('Barter', 21), ('Beggs', 16), ('Bettesworth', 22), ('Black', 23), ('Dance', 28),
  ('Fourmy', 22), ('Gurung,D', 23), ('Harrild', 26), ('Harris,D', 11), ('Hicketts', 13), ('Holton', 5),
  ('Middlehurst', 8), ('Murphy', 25), ('Spinks', 14), ('Sutton', 21), ('Trimby', 28), ('Walker,T', 23),
  ('Munro', 29)
) as v(player, apps) where a.player = v.player and a.season = 2020;

-- 3. Munro 2013 back to 24 (the sheet's own Games column says 24; one of those rounds has no score).
update season_appearances set apps = 24 where player = 'Munro' and season = 2013;
