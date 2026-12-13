-- Tenant Manager: initial schema
-- Run this once in the Supabase SQL editor (or `supabase db push`).
-- Every row belongs to the signed-in landlord (owner_id = auth.uid()).
-- Tenants never sign in: their read-only page is served by the Next.js
-- server using the share token and the service role key.

create extension if not exists pgcrypto;

-- Rooms ---------------------------------------------------------------
create table public.rooms (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  note        text,
  archived    boolean not null default false,
  created_at  timestamptz not null default now()
);

-- Tenants -------------------------------------------------------------
create table public.tenants (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name           text not null check (length(trim(name)) > 0),
  phone          text,
  move_in_date   date not null,
  move_out_date  date,
  monthly_rent   numeric(12, 2) not null default 0 check (monthly_rent >= 0),
  advance_amount numeric(12, 2) not null default 0 check (advance_amount >= 0),
  note           text,
  share_token    text not null unique default encode(gen_random_bytes(24), 'hex'),
  created_at     timestamptz not null default now(),
  check (move_out_date is null or move_out_date >= move_in_date)
);

-- Which room a tenant is (or was) in. A tenant can shift rooms; history stays.
create table public.tenancies (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  room_id     uuid not null references public.rooms (id) on delete cascade,
  start_date  date not null,
  end_date    date,
  created_at  timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);
-- At most one open stay per room and per tenant.
create unique index tenancies_one_open_per_room   on public.tenancies (room_id)   where end_date is null;
create unique index tenancies_one_open_per_tenant on public.tenancies (tenant_id) where end_date is null;
create index tenancies_tenant_idx on public.tenancies (tenant_id);

-- Electricity bills ---------------------------------------------------
create table public.electricity_bills (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tenant_id       uuid not null references public.tenants (id) on delete cascade,
  room_id         uuid references public.rooms (id) on delete set null,
  bill_month      date not null, -- first day of the month the bill is for
  previous_reading numeric(12, 2) not null check (previous_reading >= 0),
  current_reading  numeric(12, 2) not null,
  rate_per_unit   numeric(10, 2) not null check (rate_per_unit >= 0),
  units           numeric(12, 2) generated always as (current_reading - previous_reading) stored,
  amount          numeric(12, 2) generated always as (round((current_reading - previous_reading) * rate_per_unit, 2)) stored,
  photo_path      text,
  note            text,
  created_at      timestamptz not null default now(),
  check (current_reading >= previous_reading)
);
create index electricity_bills_tenant_idx on public.electricity_bills (tenant_id, bill_month desc);

-- Payments ------------------------------------------------------------
-- method 'advance' means the amount was taken out of the tenant's advance.
create table public.payments (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  amount      numeric(12, 2) not null check (amount > 0),
  paid_on     date not null,
  method      text not null check (method in ('cash', 'upi', 'bank', 'advance', 'other')),
  note        text,
  created_at  timestamptz not null default now()
);
create index payments_tenant_idx on public.payments (tenant_id, paid_on desc);

-- Row level security: only the owner can read or write their rows -----
alter table public.rooms             enable row level security;
alter table public.tenants           enable row level security;
alter table public.tenancies         enable row level security;
alter table public.electricity_bills enable row level security;
alter table public.payments          enable row level security;

create policy "owner full access" on public.rooms
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "owner full access" on public.tenants
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "owner full access" on public.tenancies
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "owner full access" on public.electricity_bills
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "owner full access" on public.payments
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create index rooms_owner_idx             on public.rooms (owner_id);
create index tenants_owner_idx           on public.tenants (owner_id);
create index tenancies_owner_idx         on public.tenancies (owner_id);
create index electricity_bills_owner_idx on public.electricity_bills (owner_id);
create index payments_owner_idx          on public.payments (owner_id);

-- Meter photos: private bucket, files stored under "<owner_id>/..." -----
insert into storage.buckets (id, name, public)
values ('meter-photos', 'meter-photos', false)
on conflict (id) do nothing;

create policy "owner reads meter photos" on storage.objects
  for select to authenticated
  using (bucket_id = 'meter-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "owner uploads meter photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'meter-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "owner updates meter photos" on storage.objects
  for update to authenticated
  using (bucket_id = 'meter-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "owner deletes meter photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'meter-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
