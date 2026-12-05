-- SHARED table: used by the Contacts screen and by SOS.
create table if not exists public.emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  relation text,
  phone text not null,
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index if not exists one_primary_per_user
  on public.emergency_contacts (user_id) where is_primary;

alter table public.emergency_contacts enable row level security;
grant select, insert, update, delete on public.emergency_contacts to authenticated;

drop policy if exists "own contacts" on public.emergency_contacts;
create policy "own contacts" on public.emergency_contacts
  for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
