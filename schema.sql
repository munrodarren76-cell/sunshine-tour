-- Sunshine Tour Golf Society: database setup
-- Paste this whole file into Supabase > SQL Editor > New query, then press Run.
-- Before running, change the email on the last line to the one you will log in with.

create table if not exists admins (email text primary key);

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

create table if not exists players (
  id bigint generated always as identity primary key,
  name text not null unique,
  handicap numeric(4,1) not null default 28.0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists events (
  id bigint generated always as identity primary key,
  event_date date not null,
  course text not null default 'WWGC',
  title text,
  first_tee text not null default '09:30',
  interval_min int not null default 8,
  groups int not null default 8,          -- tee times off the 1st
  groups_10 int not null default 0,       -- tee times off the 10th
  first_tee_10 text,
  status text not null default 'open' check (status in ('open','closed','final')),
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists bookings (
  id bigint generated always as identity primary key,
  event_id bigint not null references events(id) on delete cascade,
  player_id bigint not null references players(id) on delete cascade,
  slot int,               -- tee-time group number from 0; null means "any time"
  created_at timestamptz not null default now(),
  unique (event_id, player_id)
);

create table if not exists scores (
  id bigint generated always as identity primary key,
  event_id bigint not null references events(id) on delete cascade,
  player_id bigint not null references players(id) on delete cascade,
  holes int[] not null check (array_length(holes, 1) = 18),
  total int not null,
  submitted_at timestamptz not null default now(),
  unique (event_id, player_id)
);

create table if not exists results (
  event_id bigint not null references events(id) on delete cascade,
  player_id bigint not null references players(id) on delete cascade,
  earnings numeric(6,2) not null default 0,
  skins int not null default 0,
  team_win boolean not null default false,
  prev_hcap numeric(4,1),
  new_hcap numeric(4,1),
  note text,
  primary key (event_id, player_id)
);

alter table admins   enable row level security;
alter table players  enable row level security;
alter table events   enable row level security;
alter table bookings enable row level security;
alter table scores   enable row level security;
alter table results  enable row level security;

-- Everyone can read everything except the admin list.
drop policy if exists read_all on players;  create policy read_all on players  for select using (true);
drop policy if exists read_all on events;   create policy read_all on events   for select using (true);
drop policy if exists read_all on bookings; create policy read_all on bookings for select using (true);
drop policy if exists read_all on scores;   create policy read_all on scores   for select using (true);
drop policy if exists read_all on results;  create policy read_all on results  for select using (true);
drop policy if exists admin_read on admins; create policy admin_read on admins for select using (is_admin());

-- The organiser can change anything.
drop policy if exists admin_all on players;  create policy admin_all on players  for all using (is_admin()) with check (is_admin());
drop policy if exists admin_all on events;   create policy admin_all on events   for all using (is_admin()) with check (is_admin());
drop policy if exists admin_all on bookings; create policy admin_all on bookings for all using (is_admin()) with check (is_admin());
drop policy if exists admin_all on scores;   create policy admin_all on scores   for all using (is_admin()) with check (is_admin());
drop policy if exists admin_all on results;  create policy admin_all on results  for all using (is_admin()) with check (is_admin());

-- Players can book, move or cancel while sign-up is open.
drop policy if exists book_open on bookings;
create policy book_open on bookings for insert with check (exists (select 1 from events e where e.id = event_id and e.status = 'open'));
drop policy if exists move_open on bookings;
create policy move_open on bookings for update using (exists (select 1 from events e where e.id = event_id and e.status = 'open'))
  with check (exists (select 1 from events e where e.id = event_id and e.status = 'open'));
drop policy if exists cancel_open on bookings;
create policy cancel_open on bookings for delete using (exists (select 1 from events e where e.id = event_id and e.status = 'open'));

-- Players can enter or correct scores until the organiser finalises the day.
drop policy if exists score_open on scores;
create policy score_open on scores for insert with check (exists (select 1 from events e where e.id = event_id and e.status <> 'final'));
drop policy if exists score_fix on scores;
create policy score_fix on scores for update using (exists (select 1 from events e where e.id = event_id and e.status <> 'final'))
  with check (exists (select 1 from events e where e.id = event_id and e.status <> 'final'));

-- At most four players in a tee time.
create or replace function check_slot_size() returns trigger language plpgsql as $$
begin
  if new.slot is not null and (select count(*) from bookings b where b.event_id = new.event_id and b.slot = new.slot and b.id <> coalesce(new.id, -1)) >= 4 then
    raise exception 'That tee time is full';
  end if;
  return new;
end $$;
drop trigger if exists slot_size on bookings;
create trigger slot_size before insert or update on bookings for each row execute function check_slot_size();

-- Make sure scores add up.
create or replace function set_total() returns trigger language plpgsql as $$
begin
  new.total := (select coalesce(sum(x), 0) from unnest(new.holes) x);
  return new;
end $$;
drop trigger if exists score_total on scores;
create trigger score_total before insert or update on scores for each row execute function set_total();

-- A nickname for the write-ups only. Everything else uses the official name.
alter table players add column if not exists nickname text;

alter table events add column if not exists groups_10 int not null default 0;
alter table events add column if not exists first_tee_10 text;
-- Weekly team game (see docs/teamgames.js for the list).
alter table events add column if not exists team_game text not null default 'total';
-- Nearest-the-pin winners for divisions events, by division then hole: {"1": {"4": player_id}}
alter table events add column if not exists ntp jsonb not null default '{}';
-- Distance from the pin on par 3s, by hole: {"4": 30}. Stored in inches (decimals allowed);
-- the app shows and takes metres and centimetres.
alter table scores add column if not exists pin jsonb;

-- Hiding results until the organiser reveals them (also in hide-results.sql).
alter table events add column if not exists results_hidden boolean not null default false;

-- True unless the event's results are hidden and you aren't the organiser.
create or replace function results_visible(p_event bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or not exists (select 1 from events e where e.id = p_event and e.results_hidden);
$$;

-- While hidden, nobody but the organiser can read that event's scores or results.
-- This also keeps them out of Results by date, Player history and Course stats.
drop policy if exists read_all on scores;  create policy read_all on scores  for select using (results_visible(event_id));
drop policy if exists read_all on results; create policy read_all on results for select using (results_visible(event_id));

-- Who has sent a score (names only, no points), so "12 of 36 scores in" still works while hidden.
create or replace function scores_in(p_event bigint) returns setof bigint
language sql stable security definer set search_path = public as $$
  select player_id from scores where event_id = p_event;
$$;

-- Players send scores through this, so they can still send or correct a card while results are hidden.
create or replace function save_score(p_event bigint, p_player bigint, p_holes int[], p_pin jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() and not exists (select 1 from events e where e.id = p_event and e.status <> 'final') then
    raise exception 'Scores for this event are finalised';
  end if;
  insert into scores (event_id, player_id, holes, total, pin) values (p_event, p_player, p_holes, 0, p_pin)
  on conflict (event_id, player_id) do update set holes = excluded.holes, pin = coalesce(excluded.pin, scores.pin);
end $$;

grant execute on function results_visible(bigint), scores_in(bigint), save_score(bigint, bigint, int[], jsonb) to anon, authenticated;

-- Winnings page (also in winnings.sql): the skins draw and prize amounts per event, and each player's breakdown.
alter table events add column if not exists winnings jsonb;
-- Weekly skins shot allowance ('full', 'one' or 'gross') and the organiser's lines for the
-- night-before send-out (see sendout.sql).
alter table events add column if not exists skins_shots text not null default 'full';
alter table events add column if not exists sendout jsonb;
alter table results add column if not exists winnings jsonb;

-- Only the organiser can change winnings. Players can't write to events or results at all
-- (only the admin_all policy allows it), and once the skins draw has started their cards are
-- locked too, so nobody can change a score to win a skin. The organiser can still edit any card.
create or replace function cards_open(p_event bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from events e where e.id = p_event and e.status <> 'final'
    and coalesce(jsonb_array_length(e.winnings -> 'order'), 0) = 0);
$$;
drop policy if exists score_open on scores;
create policy score_open on scores for insert with check (cards_open(event_id));
drop policy if exists score_fix on scores;
create policy score_fix on scores for update using (cards_open(event_id)) with check (cards_open(event_id));

create or replace function save_score(p_event bigint, p_player bigint, p_holes int[], p_pin jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() and not cards_open(p_event) then
    raise exception 'Scores for this event are locked: the organiser has finalised it or started the skins draw';
  end if;
  insert into scores (event_id, player_id, holes, total, pin) values (p_event, p_player, p_holes, 0, p_pin)
  on conflict (event_id, player_id) do update set holes = excluded.holes, pin = coalesce(excluded.pin, scores.pin);
end $$;
grant execute on function cards_open(bigint), save_score(bigint, bigint, int[], jsonb) to anon, authenticated;

-- Pre-drawn skins holes (also in skins-plan.sql).
-- The pre-drawn order for each event. Only the organiser can read or change it, so players
-- can't see which holes will count while they can still change their cards.
create table if not exists skins_plans (
  event_id bigint primary key references events(id) on delete cascade,
  holes int[] not null
);
alter table skins_plans enable row level security;
drop policy if exists admin_all on skins_plans;
create policy admin_all on skins_plans for all using (is_admin()) with check (is_admin());
grant select, insert, update, delete on skins_plans to authenticated;

-- Write-up words (also in writeup.sql).
-- The organiser's own words for each event's write-up. Only the organiser can read or change
-- them, so players can't see a half-finished write-up or results that are still hidden.
create table if not exists writeups (
  event_id bigint primary key references events(id) on delete cascade,
  words jsonb not null default '{}'
);
alter table writeups enable row level security;
drop policy if exists admin_all on writeups;
create policy admin_all on writeups for all using (is_admin()) with check (is_admin());
grant select, insert, update, delete on writeups to authenticated;

-- Newer Supabase projects don't grant table access by default. Row level security
-- below still decides what each person can actually do.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
grant execute on all functions in schema public to anon, authenticated;

-- Season calendar (also in calendar.sql).

create table if not exists calendar (
  id bigint generated always as identity primary key,
  cal_date date not null,
  venue text not null default 'WWGC',
  note text,
  created_at timestamptz not null default now()
);
alter table calendar enable row level security;
drop policy if exists read_all on calendar;  create policy read_all on calendar  for select using (true);
drop policy if exists admin_all on calendar; create policy admin_all on calendar for all using (is_admin()) with check (is_admin());
grant select, insert, update, delete on calendar to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;

insert into calendar (cal_date, venue, note)
select d::date, v, n from (values
  ('2026-12-23', 'WWGC', 'Turkey Trot'),
  ('2026-12-31', 'WWGC', 'Bert 200'),
  ('2027-02-11', 'WWGC', ''),
  ('2027-03-18', 'WWGC', 'Season Proper Starts'),
  ('2027-03-25', 'WWGC', ''),
  ('2027-04-01', 'Mendip GC (TBC)', 'Away day'),
  ('2027-04-08', 'WWGC', ''),
  ('2027-04-15', 'WWGC', ''),
  ('2027-04-22', 'WWGC', ''),
  ('2027-04-29', 'WWGC', ''),
  ('2027-05-06', 'WWGC', ''),
  ('2027-05-13', 'WWGC', ''),
  ('2027-05-20', 'WWGC', ''),
  ('2027-05-27', 'WWGC', ''),
  ('2027-06-03', 'Ashley Wood (TBC)', 'Away day'),
  ('2027-06-10', 'WWGC', ''),
  ('2027-06-17', 'WWGC', ''),
  ('2027-06-24', 'WWGC', 'Ryder Cup Doubles'),
  ('2027-07-01', 'WWGC', ''),
  ('2027-07-08', 'Orchardleigh (TBC)', 'Seniors Open at WWGC'),
  ('2027-07-15', 'WWGC', ''),
  ('2027-07-22', 'WWGC', ''),
  ('2027-07-25', 'Bryn Meadows', 'Summer Tour (Over Subscribed)'),
  ('2027-07-26', 'Bryn Meadows', 'Summer Tour (Over Subscribed)'),
  ('2027-07-29', 'WWGC', ''),
  ('2027-08-05', 'WWGC', ''),
  ('2027-08-12', 'WWGC', ''),
  ('2027-08-19', 'Bridport GC', 'Away day'),
  ('2027-08-26', 'WWGC', ''),
  ('2027-09-02', 'WWGC', ''),
  ('2027-09-09', 'WWGC', ''),
  ('2027-09-16', 'WWGC', ''),
  ('2027-09-23', 'WWGC', ''),
  ('2027-09-30', 'WWGC', ''),
  ('2027-10-07', 'WWGC', ''),
  ('2027-10-14', 'WWGC', ''),
  ('2027-10-21', 'WWGC', 'Ryder Cup Singles'),
  ('2027-10-28', 'Came Down GC', 'Sunshine Tour Finale')
) as x(d, v, n)
where not exists (select 1 from calendar);

-- Sign-up only days: away days and Ryder Cup (also in away-days.sql).
alter table events add column if not exists signup_only boolean not null default false;
alter table events add column if not exists cost numeric(7,2);

-- Who has paid. Kept apart from bookings because players can change bookings themselves: here only
-- the organiser can read or tick anything, and a payment is still on record if the player cancels.
create table if not exists payments (
  event_id bigint not null references events(id) on delete cascade,
  player_id bigint not null references players(id) on delete cascade,
  paid_at timestamptz not null default now(),
  primary key (event_id, player_id)
);
alter table payments enable row level security;
drop policy if exists admin_all on payments;
create policy admin_all on payments for all using (is_admin()) with check (is_admin());
grant select, insert, update, delete on payments to authenticated;

-- On a sign-up only event nobody but the organiser can put a player in a tee time, even from a
-- phone still showing an older copy of the app.
create or replace function check_slot_size() returns trigger language plpgsql as $$
begin
  if new.slot is not null and not is_admin() and exists (select 1 from events e where e.id = new.event_id and e.signup_only) then
    new.slot := case when tg_op = 'UPDATE' then old.slot end;
  end if;
  if new.slot is not null and (select count(*) from bookings b where b.event_id = new.event_id and b.slot = new.slot and b.id <> coalesce(new.id, -1)) >= 4 then
    raise exception 'That tee time is full';
  end if;
  return new;
end $$;

-- Organiser login. CHANGE THIS to your own email address:
insert into admins (email) values ('your.email@example.com') on conflict do nothing;
