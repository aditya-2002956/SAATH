create table if not exists public.sos_alerts (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('active', 'resolved', 'cancelled')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  latitude double precision,
  longitude double precision
);

create table if not exists public.sos_locations (
  id bigint generated always as identity primary key,
  alert_id uuid not null references public.sos_alerts(id) on delete cascade,
  latitude double precision not null,
  longitude double precision not null,
  accuracy double precision,
  recorded_at timestamptz not null default now()
);

alter table public.sos_alerts enable row level security;
alter table public.sos_locations enable row level security;
grant select, insert, update on public.sos_alerts to authenticated;
grant select, insert on public.sos_locations to authenticated;

drop policy if exists "own alerts" on public.sos_alerts;
create policy "own alerts" on public.sos_alerts
  for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own alert locations" on public.sos_locations;
create policy "own alert locations" on public.sos_locations
  for all to authenticated
  using (exists (select 1 from public.sos_alerts a where a.id = alert_id and a.user_id = auth.uid()))
  with check (exists (select 1 from public.sos_alerts a where a.id = alert_id and a.user_id = auth.uid()));
