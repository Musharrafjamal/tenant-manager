-- Dues from before the app, move-out settlements, recoverable deletes, and sign-in for AI apps.
-- Additive only: new columns are nullable and new tables start empty.

-- ---------------------------------------------------------------- soft delete
-- A deleted row keeps its data and files; it is hidden until restored from Trash.
alter table public.tenants           add column if not exists deleted_at timestamptz;
alter table public.electricity_bills add column if not exists deleted_at timestamptz;
alter table public.payments          add column if not exists deleted_at timestamptz;
alter table public.tenant_documents  add column if not exists deleted_at timestamptz;

-- ---------------------------------------------------------------- dues from before the app
-- When set, rent is only counted by the app from this date; older dues are entered as one charge.
alter table public.tenants add column if not exists ledger_start date;

-- One-off charges: dues from before the app, and move-out deductions such as damage or cleaning.
create table if not exists public.extra_charges (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  kind        text not null check (kind in ('past_dues', 'damage', 'cleaning', 'other')),
  amount      numeric(12, 2) not null check (amount > 0),
  charged_on  date not null,
  note        text,
  deleted_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists extra_charges_tenant_idx on public.extra_charges (tenant_id, charged_on);
create index if not exists extra_charges_owner_idx on public.extra_charges (owner_id);
alter table public.extra_charges enable row level security;
drop policy if exists "owner full access" on public.extra_charges;
create policy "owner full access" on public.extra_charges
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------- move-out settlements
-- The advance is set against what is owed. What's left is refunded, or still to collect.
create table if not exists public.settlements (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tenant_id       uuid not null references public.tenants (id) on delete cascade,
  settled_on      date not null,
  dues            numeric(12, 2) not null default 0 check (dues >= 0),
  advance_held    numeric(12, 2) not null default 0 check (advance_held >= 0),
  advance_used    numeric(12, 2) not null default 0 check (advance_used >= 0),
  refund_amount   numeric(12, 2) not null default 0 check (refund_amount >= 0),
  collect_amount  numeric(12, 2) not null default 0 check (collect_amount >= 0),
  payment_id      uuid references public.payments (id) on delete set null,
  refund_paid_on  date,
  refund_method   text check (refund_method is null or refund_method in ('cash', 'upi', 'bank', 'other')),
  note            text,
  deleted_at      timestamptz,
  created_at      timestamptz not null default now()
);
create index if not exists settlements_tenant_idx on public.settlements (tenant_id);
create index if not exists settlements_owner_idx on public.settlements (owner_id);
create index if not exists settlements_payment_idx on public.settlements (payment_id);
alter table public.settlements enable row level security;
drop policy if exists "owner full access" on public.settlements;
create policy "owner full access" on public.settlements
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------- sign-in for AI apps (OAuth)
-- Only the server (service role) reads these. Secrets are stored as SHA-256 hashes.
create table if not exists public.oauth_clients (
  client_id      text primary key,
  client_name    text,
  redirect_uris  text[] not null,
  created_at     timestamptz not null default now()
);
create table if not exists public.oauth_codes (
  code_hash       text primary key,
  client_id       text not null references public.oauth_clients (client_id) on delete cascade,
  owner_id        uuid not null references auth.users (id) on delete cascade,
  redirect_uri    text not null,
  code_challenge  text not null,
  scope           text,
  expires_at      timestamptz not null,
  used_at         timestamptz,
  created_at      timestamptz not null default now()
);
create table if not exists public.oauth_tokens (
  token_hash    text primary key,
  kind          text not null check (kind in ('access', 'refresh')),
  client_id     text not null references public.oauth_clients (client_id) on delete cascade,
  owner_id      uuid not null references auth.users (id) on delete cascade,
  scope         text,
  expires_at    timestamptz not null,
  revoked_at    timestamptz,
  last_used_at  timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists oauth_codes_client_idx on public.oauth_codes (client_id);
create index if not exists oauth_codes_owner_idx on public.oauth_codes (owner_id);
create index if not exists oauth_tokens_client_idx on public.oauth_tokens (client_id);
create index if not exists oauth_tokens_owner_idx on public.oauth_tokens (owner_id);
alter table public.oauth_clients enable row level security;
alter table public.oauth_codes   enable row level security;
alter table public.oauth_tokens  enable row level security;
-- The landlord can see and switch off the AI apps signed in to their account.
drop policy if exists "owner reads own tokens" on public.oauth_tokens;
drop policy if exists "owner revokes own tokens" on public.oauth_tokens;
create policy "owner reads own tokens" on public.oauth_tokens
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "owner revokes own tokens" on public.oauth_tokens
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists "signed-in users read client names" on public.oauth_clients;
create policy "signed-in users read client names" on public.oauth_clients
  for select to authenticated using (true);
