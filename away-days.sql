-- Sunshine Tour: sign-up only days (away days and Ryder Cup), where players sign up without a tee time and the organiser ticks who has paid.
-- Paste into Supabase > SQL Editor and press Run, once. It is safe to run more than once.
-- (The same lines are in schema.sql, so a fresh setup gets them too.)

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
