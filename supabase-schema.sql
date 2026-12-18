-- ============================================================================
-- CUT/ROOM — Unified Supabase Schema (Web Dashboard + n8n Automation Workflow)
-- Safe & idempotent: preserves existing public.invoices columns and rows.
-- Run once in: Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Unified invoices table (shared by n8n workflow & web dashboard)
create table if not exists public.invoices (
  invoice_id uuid primary key default gen_random_uuid(),
  invoice_number text unique not null,
  idempotency_key text unique not null,
  dedupe_hash text,
  client_id text,
  client_name text,
  client_email text,
  client_company text,
  project_context text default '',
  line_items jsonb not null default '[]'::jsonb,
  currency text not null default 'USD',
  subtotal numeric not null default 0,
  discount numeric not null default 0,
  tax_rate numeric not null default 0,
  tax_amount numeric not null default 0,
  grand_total numeric not null default 0,
  issue_date date not null default current_date,
  due_date date not null default (current_date + 7),
  status text not null default 'Sent',
  pdf_drive_url text,
  reminder_stage int not null default 0,
  audit_log jsonb not null default '[]'::jsonb
);

-- Add optional web-dashboard columns onto existing public.invoices safely
alter table public.invoices add column if not exists owner_id uuid references auth.users(id) on delete cascade;
alter table public.invoices add column if not exists client_phone text not null default '';
alter table public.invoices add column if not exists client_address text not null default '';
alter table public.invoices add column if not exists due_days int not null default 7;
alter table public.invoices add column if not exists paid_at timestamptz;
alter table public.invoices add column if not exists turnaround_days int not null default 0;
alter table public.invoices add column if not exists style jsonb;
alter table public.invoices add column if not exists sender_profile jsonb not null default '{}'::jsonb;
alter table public.invoices add column if not exists created_at timestamptz not null default now();
alter table public.invoices add column if not exists updated_at timestamptz not null default now();

-- Allow both web-dashboard Drafts and all n8n workflow statuses (case-insensitive)
alter table public.invoices drop constraint if exists invoices_status_check;
alter table public.invoices
  add constraint invoices_status_check
  check (lower(status) in ('draft', 'pending approval', 'pending', 'sent', 'paid', 'overdue', 'rejected'));

-- 2. Saved clients (used by web dashboard & autofilled into invoices / n8n payloads)
create table if not exists public.clients (
  id text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  email text not null default '—',
  phone text not null default '',
  address text not null default '',
  company text not null default '—',
  currency text not null default 'USD',
  tax_rate numeric not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Service rate-card presets
create table if not exists public.presets (
  id text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  unit_price numeric not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Per-user studio workspace settings (quick-edit note, default invoice branding & user/bank profile)
create table if not exists public.studio_settings (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Ravi',
  email text not null default '',
  note text not null default '',
  invoice_style jsonb not null default '{}'::jsonb,
  user_profile jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.studio_settings add column if not exists user_profile jsonb not null default '{}'::jsonb;

-- Indexes
create index if not exists idx_invoices_owner_id on public.invoices (owner_id);
create index if not exists idx_invoices_status_due on public.invoices (status, due_date);
create index if not exists idx_clients_owner_id on public.clients (owner_id);
create index if not exists idx_presets_owner_id on public.presets (owner_id);

-- Lock down privileges: authenticated users only (n8n service_role bypasses RLS automatically)
revoke all on public.invoices from anon;
revoke all on public.clients from anon;
revoke all on public.presets from anon;
revoke all on public.studio_settings from anon;

grant select, insert, update, delete on public.invoices to authenticated;
grant select, insert, update, delete on public.clients to authenticated;
grant select, insert, update, delete on public.presets to authenticated;
grant select, insert, update, delete on public.studio_settings to authenticated;

-- Enable Row-Level Security (RLS)
alter table public.invoices enable row level security;
alter table public.clients enable row level security;
alter table public.presets enable row level security;
alter table public.studio_settings enable row level security;

-- Invoices policies (authenticated owner can manage own rows + view/update n8n rows where owner_id is null)
drop policy if exists "invoices_select_own_or_n8n" on public.invoices;
create policy "invoices_select_own_or_n8n" on public.invoices
  for select to authenticated
  using (owner_id = auth.uid() or owner_id is null);

drop policy if exists "invoices_insert_own" on public.invoices;
create policy "invoices_insert_own" on public.invoices
  for insert to authenticated
  with check (owner_id = auth.uid());

drop policy if exists "invoices_update_own_or_n8n" on public.invoices;
create policy "invoices_update_own_or_n8n" on public.invoices
  for update to authenticated
  using ((owner_id = auth.uid() or owner_id is null) and lower(status) <> 'paid')
  with check (owner_id = auth.uid() or owner_id is null);

drop policy if exists "invoices_delete_own_drafts" on public.invoices;
drop policy if exists "invoices_delete_own_or_n8n" on public.invoices;
create policy "invoices_delete_own_or_n8n" on public.invoices
  for delete to authenticated
  using (owner_id = auth.uid() or owner_id is null);

-- Clients policies
drop policy if exists "clients_owner_all" on public.clients;
create policy "clients_owner_all" on public.clients
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

-- Presets policies
drop policy if exists "presets_owner_all" on public.presets;
create policy "presets_owner_all" on public.presets
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

-- Studio settings policies
drop policy if exists "studio_settings_owner_all" on public.studio_settings;
create policy "studio_settings_owner_all" on public.studio_settings
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

-- Enable Realtime broadcasts so n8n updates appear live in the dashboard
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'invoices'
  ) then
    alter publication supabase_realtime add table public.invoices;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'clients'
  ) then
    alter publication supabase_realtime add table public.clients;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'presets'
  ) then
    alter publication supabase_realtime add table public.presets;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'studio_settings'
  ) then
    alter publication supabase_realtime add table public.studio_settings;
  end if;
end $$;
