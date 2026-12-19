-- Sunshine Tour: the organiser's winnings page (team game, individual prizes and skins).
-- Paste into Supabase > SQL Editor and press Run, once. It is safe to run more than once.
-- (The same lines are in schema.sql, so a fresh setup gets them too.)

-- The skins draw, prize amounts and extras for an event, saved as the organiser goes.
alter table events add column if not exists winnings jsonb;
-- What each player's winnings were made of: {"team": 3, "prize": 8, "pos": "2nd", "skins": 4, "skin_holes": [7], "other": 0}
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
