-- Sunshine Tour: an alert on the organiser's phone when a player books in or cancels.
-- Paste into Supabase > SQL Editor and press Run. It is safe to run more than once:
-- it keeps the same topic, and each run sends a test alert.
--
-- Alerts go through the free ntfy app (https://ntfy.sh). Run this, then subscribe in the app
-- to the topic it shows. Anyone who knows the topic can read the alerts, so keep it private:
-- it is made up here, at random, and never stored in this repository.

create extension if not exists pg_net with schema extensions;

-- One row: the private topic. Only the organiser can read or change it.
create table if not exists alert_settings (
  id int primary key default 1 check (id = 1),
  topic text not null,
  enabled boolean not null default true
);
alter table alert_settings enable row level security;
drop policy if exists admin_all on alert_settings;
create policy admin_all on alert_settings for all using (is_admin()) with check (is_admin());
revoke all on alert_settings from anon;
grant select, insert, update, delete on alert_settings to authenticated;
insert into alert_settings (topic)
values ('sunshine-' || left(replace(gen_random_uuid()::text, '-', ''), 12)) on conflict (id) do nothing;

-- Runs after a booking is added or removed. Changes made while logged in as the organiser,
-- moves to another tee time, and past events send nothing.
create or replace function alert_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  b bookings; ev events; dest text; who text; tee text := 'Any time'; n int; tenth boolean;
begin
  if tg_op = 'DELETE' then b := old; else b := new; end if;
  if is_admin() then return null; end if;
  select topic into dest from alert_settings where enabled;
  select * into ev from events where id = b.event_id;
  if dest is null or ev.id is null or ev.event_date < (now() at time zone 'Europe/London')::date then return null; end if;
  select name into who from players where id = b.player_id;
  if who is null then return null; end if;
  select count(*) into n from bookings where event_id = b.event_id;
  if b.slot is not null then
    tenth := b.slot >= ev.groups;
    tee := to_char((case when tenth then coalesce(nullif(ev.first_tee_10, ''), ev.first_tee) else ev.first_tee end)::time
      + make_interval(mins => (case when tenth then b.slot - ev.groups else b.slot end) * ev.interval_min), 'HH24:MI')
      || case when tenth then ' (10th tee)' else ' (1st tee)' end;
  end if;
  perform net.http_post(url := 'https://ntfy.sh/', body := jsonb_build_object(
    'topic', dest,
    'title', who || case when tg_op = 'DELETE' then ' has cancelled' else ' has booked in' end,
    'message', case when tg_op = 'DELETE' then 'Tee time was: ' else '' end || tee || E'\n'
      || coalesce(nullif(ev.title, ''), ev.course) || ', ' || to_char(ev.event_date, 'FMDy FMDD Mon') || E'\n'
      || n || case when n = 1 then ' player' else ' players' end || ' booked in',
    'tags', jsonb_build_array(case when tg_op = 'DELETE' then 'x' else 'golf' end),
    'click', 'https://munrodarren76-cell.github.io/sunshine-tour/#/e/' || ev.id || '/signup'));
  return null;
exception when others then
  return null; -- a problem with alerts must never stop a player booking or cancelling
end $$;
drop trigger if exists booking_alert on bookings;
create trigger booking_alert after insert or delete on bookings for each row execute function alert_booking();

-- Send a test alert, then show the topic to type into the ntfy app.
select net.http_post(url := 'https://ntfy.sh/', body := jsonb_build_object(
  'topic', topic, 'title', 'Sunshine Tour alerts are working',
  'message', 'You''ll get one of these when a player books in or cancels.', 'tags', jsonb_build_array('golf')))
from alert_settings;
select topic as "Topic to type into the ntfy app" from alert_settings;
