-- Sunshine Tour: let the organiser hide an event's results until they reveal them.
-- Paste into Supabase > SQL Editor and press Run, once. It is safe to run more than once.
-- (The same lines are at the end of schema.sql, so a fresh setup gets them too.)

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
-- (winnings.sql replaces this with a version that also locks cards once the skins draw starts: run it after this file.)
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
