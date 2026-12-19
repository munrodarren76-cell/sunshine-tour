-- Sunshine Tour: pre-draw the 18 skins holes before the event.
-- Paste into Supabase > SQL Editor and press Run, once. It is safe to run more than once.
-- (The same lines are in schema.sql, so a fresh setup gets them too.)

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
