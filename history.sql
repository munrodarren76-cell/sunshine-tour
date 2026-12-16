-- Sunshine Tour Golf Society: past rounds and course cards
-- Run this once in Supabase > SQL Editor, after schema.sql. It is safe to run again.
-- Then import history_rounds.csv into the history_rounds table (see README).

-- Par and stroke index for each course, from the Courses tab of Sunshine Tour (Charts).
create table if not exists courses (
  code text primary key,
  par int[] check (par is null or array_length(par, 1) = 18),
  si int[] check (si is null or array_length(si, 1) = 18)
);

insert into courses (code, par, si) values
  ('WWGC',             '{4,5,4,3,4,4,3,4,3,4,4,5,3,4,4,3,5,4}', '{13,15,17,11,1,7,5,3,9,8,16,18,4,6,2,14,12,10}'),
  ('RushmoreGC',       '{4,4,4,3,4,3,5,4,4,4,4,5,4,3,5,4,3,4}', '{11,5,9,17,15,3,13,1,7,6,12,4,2,14,16,18,8,10}'),
  ('MendipGC',         '{4,4,4,5,4,4,4,3,5,4,4,3,4,4,4,4,4,3}', '{16,6,4,14,10,8,2,12,18,1,9,11,13,7,3,5,17,15}'),
  ('OrchardleighGC',   '{4,5,3,4,4,4,3,4,5,3,4,5,4,5,4,4,3,4}', '{10,16,4,8,14,2,18,6,12,9,3,17,13,1,11,5,15,7}'),
  ('WeybrookGC',       '{5,4,3,4,4,4,3,4,5,5,3,4,4,4,5,3,4,4}', '{11,5,17,13,1,3,9,15,7,6,8,2,18,12,10,16,4,14}'),
  ('BridportGC',       '{4,4,5,3,5,3,4,4,4,3,4,5,4,3,4,5,4,3}', '{4,2,10,14,8,16,18,12,6,11,3,7,9,15,1,5,13,17}'),
  ('Bath GC',          '{4,4,4,3,4,5,4,4,4,4,3,4,4,3,5,4,4,4}', '{13,17,3,15,1,7,11,9,5,8,12,4,2,18,14,10,16,6}'),
  ('WoodburyPark',     '{4,5,3,4,3,4,4,4,5,4,4,4,4,5,3,5,4,3}', '{5,7,13,3,17,9,11,1,15,18,4,2,6,14,10,12,8,16}'),
  ('AshleyWood',       '{5,4,5,3,4,4,3,4,3,4,4,4,4,4,4,4,4,3}', '{16,2,14,12,6,4,18,8,10,1,15,17,9,5,13,3,7,11}'),
  ('Erlestoke',        '{4,3,4,3,5,4,3,5,4,4,4,4,5,5,3,4,4,4}', '{13,7,1,17,5,11,15,3,9,12,2,8,18,10,16,4,14,6}'),
  ('DonningtonValley', '{5,4,4,4,4,4,4,4,3,4,3,4,4,4,5,3,4,4}', '{12,10,8,4,6,2,16,14,18,17,9,7,15,5,1,13,3,11}'),
  ('TheSpringsGC',     '{4,3,5,4,4,4,4,3,5,3,4,4,4,5,5,3,4,4}', '{12,18,10,2,14,4,16,8,6,9,13,5,1,11,3,15,17,7}'),
  ('WarehamGC',        '{4,4,3,3,4,4,4,4,5,4,3,4,4,4,3,4,4,4}', '{7,1,13,11,17,9,15,3,5,16,18,2,4,12,10,8,6,14}'),
  ('MeonValley',       '{5,4,4,3,4,4,3,5,4,5,4,3,4,3,4,4,4,4}', '{11,1,7,15,3,13,17,5,9,4,8,14,12,10,16,2,6,18}')
on conflict (code) do update set par = excluded.par, si = excluded.si;

-- Every round played before the app, one row per player per day.
-- Rounds from 3 September 2020 have points for each hole; older ones only have a total.
create table if not exists history_rounds (
  id bigint generated always as identity primary key,
  round_date date not null,
  player text not null,
  team text,
  course text not null default 'WWGC',
  h1 int, h2 int, h3 int, h4 int, h5 int, h6 int, h7 int, h8 int, h9 int,
  h10 int, h11 int, h12 int, h13 int, h14 int, h15 int, h16 int, h17 int, h18 int,
  total int not null,
  new_hcap numeric(4,1),
  earnings numeric(7,2) not null default 0,
  team_win boolean not null default false,
  prev_hcap numeric(4,1),
  source text,
  unique (round_date, player)
);
create index if not exists history_rounds_date on history_rounds (round_date);

alter table courses        enable row level security;
alter table history_rounds enable row level security;
drop policy if exists read_all on courses;         create policy read_all on courses         for select using (true);
drop policy if exists read_all on history_rounds;  create policy read_all on history_rounds  for select using (true);
drop policy if exists admin_all on courses;        create policy admin_all on courses        for all using (is_admin()) with check (is_admin());
drop policy if exists admin_all on history_rounds; create policy admin_all on history_rounds for all using (is_admin()) with check (is_admin());

-- One list of every round: the history above plus every score entered in the app.
create or replace view all_rounds with (security_invoker = true) as
  select 'h' || hr.id as key, hr.round_date, hr.player, hr.team, hr.course,
    case when hr.h1 is null then null else array[hr.h1, hr.h2, hr.h3, hr.h4, hr.h5, hr.h6, hr.h7, hr.h8, hr.h9,
      hr.h10, hr.h11, hr.h12, hr.h13, hr.h14, hr.h15, hr.h16, hr.h17, hr.h18] end as holes,
    hr.total, hr.new_hcap, hr.earnings, hr.team_win, hr.prev_hcap, false as live
  from history_rounds hr
  union all
  select 's' || s.id, e.event_date, p.name, case when b.slot is null then null else chr(65 + b.slot) end, e.course,
    s.holes, s.total, r.new_hcap, coalesce(r.earnings, 0), coalesce(r.team_win, false), r.prev_hcap, true
  from scores s
  join events e on e.id = s.event_id
  join players p on p.id = s.player_id
  left join results r on r.event_id = s.event_id and r.player_id = s.player_id
  left join bookings b on b.event_id = s.event_id and b.player_id = s.player_id;

grant select, insert, update, delete on courses, history_rounds to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
grant select on all_rounds to anon, authenticated;
