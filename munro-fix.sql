-- Sunshine Tour: Darren's missing 2013 round and his appearances for 2013 and 2020.
-- Paste into Supabase > SQL Editor and press Run, once. It is safe to run again.
-- The 18 July 2013 round (33 pts, handicap stays 10.0) wasn't in the 2013 sheet. Of the 24 appearances listed
-- for 2013 one belongs to 2020, so 2013 becomes 23 and 2020 becomes 30: still 432 in all, now matching 432 rounds.

insert into history_rounds (round_date, player, total, new_hcap, earnings, prev_hcap, source)
values ('2013-07-18', 'Munro', 33, 10.0, 0.00, 10.0, 'Darren, Dec 2026')
on conflict (round_date, player) do update set total = excluded.total, new_hcap = excluded.new_hcap, prev_hcap = excluded.prev_hcap;

update season_appearances set apps = 23 where player = 'Munro' and season = 2013;
update season_appearances set apps = 30 where player = 'Munro' and season = 2020;
