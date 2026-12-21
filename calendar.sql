-- Sunshine Tour: the season calendar, which the organiser edits on the Organiser > Calendar page.
-- Paste into Supabase > SQL Editor and press Run, once. It is safe to run more than once:
-- the 2027 dates are only added if the calendar is empty.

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
