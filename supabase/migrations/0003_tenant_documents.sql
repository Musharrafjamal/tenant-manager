-- Documents attached to a tenant (ID proof, agreement, other). Private to the landlord:
-- never read by the tenant's shared page.

create table if not exists public.tenant_documents (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  kind        text not null default 'other' check (kind in ('id_proof', 'agreement', 'other')),
  note        text,
  file_path   text not null,
  mime_type   text,
  size_bytes  integer,
  created_at  timestamptz not null default now()
);
create index if not exists tenant_documents_tenant_idx on public.tenant_documents (tenant_id, created_at desc);
create index if not exists tenant_documents_owner_idx on public.tenant_documents (owner_id);

alter table public.tenant_documents enable row level security;
drop policy if exists "owner full access" on public.tenant_documents;
create policy "owner full access" on public.tenant_documents
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Private bucket, files under "<owner_id>/<tenant_id>/...", at most 10 MB each.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tenant-docs', 'tenant-docs', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do nothing;

drop policy if exists "owner reads tenant docs" on storage.objects;
drop policy if exists "owner uploads tenant docs" on storage.objects;
drop policy if exists "owner deletes tenant docs" on storage.objects;
create policy "owner reads tenant docs" on storage.objects
  for select to authenticated
  using (bucket_id = 'tenant-docs' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "owner uploads tenant docs" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'tenant-docs' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "owner deletes tenant docs" on storage.objects
  for delete to authenticated
  using (bucket_id = 'tenant-docs' and (storage.foldername(name))[1] = (select auth.uid())::text);
