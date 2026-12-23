-- Sunshine Tour: share the write-up between your devices (start on the iPad, send from the iPhone).
-- Paste into Supabase > SQL Editor and press Run, once. It is safe to run more than once.
-- (The same lines are in schema.sql, so a fresh setup gets them too.)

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
