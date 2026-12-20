-- =====================================================================
-- SAATH · SOS + Emergency Alerts module: enhancements
--
-- Run AFTER 002_sos.sql, which creates sos_alerts and sos_locations.
-- This file does not create, drop or rename either of those tables.
--
-- Adds:
--   - two location columns on sos_alerts
--   - latitude/longitude range checks on sos_alerts and sos_locations
--   - the "one active alert per user" rule and a history index
--   - tighter permissions and security rules on sos_locations
--   - sos_alert_notifications, with its security rules
-- =====================================================================

begin;

-- ========== sos_alerts: extra columns ==========
alter table public.sos_alerts
  add column if not exists location_accuracy_m real,
  add column if not exists location_updated_at timestamptz;

-- ========== Coordinate range checks ==========
-- Postgres has no "add constraint if not exists", so look each one up by
-- name first and add it only if it is missing.
do $$
begin
  if not exists (select 1 from pg_constraint
      where conrelid = 'public.sos_alerts'::regclass
        and conname = 'sos_alerts_latitude_check') then
    alter table public.sos_alerts
      add constraint sos_alerts_latitude_check check (latitude between -90 and 90);
  end if;

  if not exists (select 1 from pg_constraint
      where conrelid = 'public.sos_alerts'::regclass
        and conname = 'sos_alerts_longitude_check') then
    alter table public.sos_alerts
      add constraint sos_alerts_longitude_check check (longitude between -180 and 180);
  end if;

  if not exists (select 1 from pg_constraint
      where conrelid = 'public.sos_locations'::regclass
        and conname = 'sos_locations_lat_range') then
    alter table public.sos_locations
      add constraint sos_locations_lat_range check (latitude between -90 and 90);
  end if;

  if not exists (select 1 from pg_constraint
      where conrelid = 'public.sos_locations'::regclass
        and conname = 'sos_locations_lng_range') then
    alter table public.sos_locations
      add constraint sos_locations_lng_range check (longitude between -180 and 180);
  end if;
end
$$;

-- ========== sos_alerts: indexes ==========
-- Only one ACTIVE alert per user (prevents duplicate SOS records).
-- The app looks for this exact index name, so do not rename it.
create unique index if not exists one_active_alert_per_user
  on public.sos_alerts (user_id) where status = 'active';

-- Fast "my history, newest first"
create index if not exists sos_alerts_user_history
  on public.sos_alerts (user_id, started_at desc);

-- ========== sos_alert_notifications: one row per contact per SOS ==========
create table if not exists public.sos_alert_notifications (
  id            uuid primary key default gen_random_uuid(),
  alert_id      uuid not null references public.sos_alerts (id) on delete cascade,
  contact_id    uuid,  -- optional contact id; not linked by a foreign key
  contact_name  text not null,
  contact_phone text not null,
  channel       text not null default 'sms' check (channel in ('sms', 'push')),
  status        text not null default 'pending'
                  check (status in ('pending', 'sent', 'delivered', 'failed')),
  error_message text,
  sent_at       timestamptz,
  updated_at    timestamptz not null default now(),
  unique (alert_id, contact_phone, channel)
);

create index if not exists sos_notifications_by_alert
  on public.sos_alert_notifications (alert_id);

-- ========== Permissions ==========
-- Supabase may give tables broad default permissions, so remove them
-- first, then grant only what we need. Nobody gets delete.
-- (Row level security is already switched on for sos_alerts and
-- sos_locations in 002_sos.sql.)
revoke all on public.sos_alerts from anon, authenticated;
grant select, insert, update on public.sos_alerts to authenticated;

revoke all on public.sos_alert_notifications from anon, authenticated;
grant select, insert, update on public.sos_alert_notifications to authenticated;

-- Location points can be added and read, but never changed or deleted.
revoke all on public.sos_locations from public, anon, authenticated;
grant select, insert on public.sos_locations to authenticated;

-- ========== sos_locations: row level security ==========
-- Replace the single "for all" rule from 002_sos.sql with one rule for
-- reading and one for adding, both limited to the user's OWN alerts.
drop policy if exists "own alert locations" on public.sos_locations;

drop policy if exists "read own alert locations" on public.sos_locations;
create policy "read own alert locations" on public.sos_locations
  for select to authenticated
  using (exists (
    select 1 from public.sos_alerts a
    where a.id = alert_id and a.user_id = (select auth.uid())));

drop policy if exists "add own alert locations" on public.sos_locations;
create policy "add own alert locations" on public.sos_locations
  for insert to authenticated
  with check (exists (
    select 1 from public.sos_alerts a
    where a.id = alert_id and a.user_id = (select auth.uid())));

-- ========== sos_alert_notifications: row level security ==========
-- Signed-in users can only reach notifications of their OWN alerts.
alter table public.sos_alert_notifications enable row level security;

drop policy if exists "read own notifications" on public.sos_alert_notifications;
create policy "read own notifications" on public.sos_alert_notifications
  for select to authenticated
  using (exists (
    select 1 from public.sos_alerts a
    where a.id = alert_id and a.user_id = (select auth.uid())));

drop policy if exists "create own notifications" on public.sos_alert_notifications;
create policy "create own notifications" on public.sos_alert_notifications
  for insert to authenticated
  with check (exists (
    select 1 from public.sos_alerts a
    where a.id = alert_id and a.user_id = (select auth.uid())));

drop policy if exists "update own notifications (MVP)" on public.sos_alert_notifications;
create policy "update own notifications (MVP)" on public.sos_alert_notifications
  for update to authenticated
  using (exists (
    select 1 from public.sos_alerts a
    where a.id = alert_id and a.user_id = (select auth.uid())))
  with check (exists (
    select 1 from public.sos_alerts a
    where a.id = alert_id and a.user_id = (select auth.uid())));

commit;
