-- Sunshine Tour: tidy the 2013-2018 rounds after importing sunshine_early_rounds.csv.
-- Paste into Supabase > SQL Editor and press Run. It is safe to run more than once.

-- 1. Names the script couldn't match.
update history_rounds h set player = 'Kent'
  where source like 'Traditional%' and player = 'Ewan'
  and not exists (select 1 from history_rounds x where x.round_date = h.round_date and x.player = 'Kent');
update history_rounds h set player = 'Worts'
  where source like 'Traditional%' and player = 'Wurtz'
  and not exists (select 1 from history_rounds x where x.round_date = h.round_date and x.player = 'Worts');

-- 2. Players to add to the all-time list: count their appearances in each season from these rounds.
insert into season_appearances (player, season, apps)
select player, substring(source from '[0-9]{4}')::int, count(*)
from history_rounds
where source like 'Traditional%' and player in ('Gunter', 'Gurung,P', 'Hooper', 'Millar', 'Ovenden', 'Theobald')
group by 1, 2
on conflict (player, season) do update set apps = excluded.apps;

-- 3. Remove the early rounds of anyone still not on the all-time list.
delete from history_rounds
where source like 'Traditional%'
  and player not in (select distinct player from season_appearances);

-- Check: early rounds kept, by season.
select substring(source from '[0-9]{4}') as season, count(*) as rounds, count(distinct player) as players
from history_rounds where source like 'Traditional%' group by 1 order by 1;
