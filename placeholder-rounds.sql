-- Sunshine Tour: placeholder rounds so rounds recorded match the All Time Appearances sheet.
-- Each is 32 points at WWGC, playing off the handicap the player had then, with no change and nothing won.
-- Paste into Supabase > SQL Editor and press Run. It is safe to run again.
insert into history_rounds (round_date, player, course, total, new_hcap, earnings, prev_hcap, source) values
  ('2013-07-24', 'Munro',      'WWGC', 32, 10.0, 0, 10.0, 'Placeholder'),
  ('2021-07-22', 'Brand',      'WWGC', 32, 19.3, 0, 19.3, 'Placeholder'),
  ('2021-08-05', 'Greatley,M', 'WWGC', 32, 17.8, 0, 17.8, 'Placeholder')
on conflict (round_date, player) do nothing;

-- Extra cards removed so these players match the sheet (Darren's choice).
delete from history_rounds where round_date = '2013-12-27' and player in ('Trimby', 'Greatley,J', 'Warrington');
delete from history_rounds where round_date = '2019-12-23' and player = 'Ossie';
