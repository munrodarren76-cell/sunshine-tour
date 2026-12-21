-- Sunshine Tour: count the 27 Dec 2013 round in the 2013 appearances for Trimby, Greatley,J and Warrington.
-- It is on the 2013 handicap sheet but was missing from their appearances. Darren chose to count it in 2013.
-- Paste into Supabase > SQL Editor and press Run. It is safe to run again.
update season_appearances a set apps = v.apps from (values
  ('Trimby', 23),
  ('Greatley,J', 9),
  ('Warrington', 19)
) as v(player, apps) where a.player = v.player and a.season = 2013;
