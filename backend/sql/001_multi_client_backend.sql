-- ============================================================================
-- CUT/ROOM — Multi-Client Backend Migration (001_multi_client_backend.sql)
-- Safe & idempotent: preserves existing clients, presets, studio_settings,
-- and invoices tables and all existing rows.
-- Run once in: Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Google OAuth2 Integrations (encrypted refresh tokens, strictly server-only)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.google_integrations (
  owner_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  google_email TEXT NOT NULL,
  encrypted_refresh_token TEXT NOT NULL,
  gdrive_folder_id TEXT,
  gdrive_folder_name TEXT DEFAULT 'Client Invoices',
  scopes TEXT[] NOT NULL DEFAULT '{}',
  connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_active BOOLEAN NOT NULL DEFAULT true
);

-- Enforce strict RLS & hide encrypted_refresh_token from client roles
ALTER TABLE public.google_integrations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.google_integrations FROM anon;
REVOKE ALL ON public.google_integrations FROM authenticated;
REVOKE SELECT (encrypted_refresh_token) ON public.google_integrations FROM anon, authenticated;

-- Allow authenticated owners to read non-secret columns only via policy or safe view
GRANT SELECT (owner_id, google_email, gdrive_folder_id, gdrive_folder_name, scopes, connected_at, updated_at, is_active)
  ON public.google_integrations TO authenticated;

GRANT ALL ON public.google_integrations TO service_role;

DROP POLICY IF EXISTS "google_integrations_select_own" ON public.google_integrations;
CREATE POLICY "google_integrations_select_own" ON public.google_integrations
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

-- Safe non-secret view for frontend inspection (uses security_invoker so RLS applies)
DROP VIEW IF EXISTS public.google_integration_status;
CREATE VIEW public.google_integration_status
  WITH (security_invoker = true) AS
SELECT
  owner_id,
  google_email,
  gdrive_folder_id,
  gdrive_folder_name,
  connected_at,
  is_active
FROM public.google_integrations;

REVOKE ALL ON public.google_integration_status FROM anon;
GRANT SELECT ON public.google_integration_status TO authenticated;
GRANT ALL ON public.google_integration_status TO service_role;

-- ----------------------------------------------------------------------------
-- 2. Per-owner nullable profile/bank & config columns on public.studio_settings
-- ----------------------------------------------------------------------------
ALTER TABLE public.studio_settings ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE public.studio_settings ADD COLUMN IF NOT EXISTS bank_account_holder TEXT;
ALTER TABLE public.studio_settings ADD COLUMN IF NOT EXISTS bank_account_number TEXT;
ALTER TABLE public.studio_settings ADD COLUMN IF NOT EXISTS bank_ifsc_code TEXT;
ALTER TABLE public.studio_settings ADD COLUMN IF NOT EXISTS bank_name TEXT;
ALTER TABLE public.studio_settings ADD COLUMN IF NOT EXISTS bank_branch TEXT;
ALTER TABLE public.studio_settings ADD COLUMN IF NOT EXISTS user_profile JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.studio_settings ADD COLUMN IF NOT EXISTS invoice_prefix TEXT DEFAULT 'INV';
ALTER TABLE public.studio_settings ADD COLUMN IF NOT EXISTS numbering_mode TEXT DEFAULT 'indian_fy';
ALTER TABLE public.studio_settings ADD COLUMN IF NOT EXISTS starting_sequence INTEGER DEFAULT 0;
ALTER TABLE public.studio_settings ADD COLUMN IF NOT EXISTS default_currency TEXT DEFAULT 'INR';
ALTER TABLE public.studio_settings ADD COLUMN IF NOT EXISTS default_document_type TEXT DEFAULT 'Proforma Invoice';
ALTER TABLE public.studio_settings ADD COLUMN IF NOT EXISTS approval_threshold NUMERIC(12,2);
ALTER TABLE public.studio_settings ADD COLUMN IF NOT EXISTS dunning_enabled BOOLEAN DEFAULT true;
ALTER TABLE public.studio_settings ADD COLUMN IF NOT EXISTS tagline TEXT DEFAULT 'Editorial · Color Grade · Sound Design';
ALTER TABLE public.studio_settings ADD COLUMN IF NOT EXISTS payment_instructions TEXT;

-- Validate numbering_mode cleanly without failing on existing rows
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'studio_settings_numbering_mode_check'
  ) THEN
    ALTER TABLE public.studio_settings
      ADD CONSTRAINT studio_settings_numbering_mode_check
      CHECK (numbering_mode IN ('indian_fy', 'calendar_year'));
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Per-owner nullable columns & multi-tenant unique indexes on public.invoices
-- ----------------------------------------------------------------------------
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS document_type TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS financial_year TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS sequence_number INTEGER;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS payment_communication TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS amount_in_words TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS sender_profile JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS gmail_message_id TEXT;

-- Replace any legacy GLOBAL unique constraints on invoice_number / idempotency_key
-- so multiple isolated studio owners can each start at INV/26-27/0001
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_invoice_number_key;
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_idempotency_key_key;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'invoices_owner_invoice_number_key'
      AND conrelid = 'public.invoices'::regclass
  ) THEN
    ALTER TABLE public.invoices
      ADD CONSTRAINT invoices_owner_invoice_number_key
      UNIQUE (owner_id, invoice_number);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_owner_idempotency
  ON public.invoices (owner_id, idempotency_key);

CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_owner_fy_seq
  ON public.invoices (owner_id, financial_year, sequence_number)
  WHERE sequence_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invoices_dunning_scan
  ON public.invoices (status, due_date, reminder_stage)
  WHERE status IN ('Sent', 'Overdue');

-- ----------------------------------------------------------------------------
-- 4. Strict multi-tenant Row-Level Security (no USING (true), no NULL owner leak)
-- ----------------------------------------------------------------------------
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.presets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

-- Remove all existing policies on the 4 tenant tables before installing strict ones
DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('clients', 'presets', 'studio_settings', 'invoices')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;
END $$;

-- Strict authenticated tenant isolation
CREATE POLICY "clients_tenant_isolation" ON public.clients
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY "presets_tenant_isolation" ON public.presets
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY "studio_settings_tenant_isolation" ON public.studio_settings
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY "invoices_tenant_isolation_select" ON public.invoices
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

CREATE POLICY "invoices_tenant_isolation_insert" ON public.invoices
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY "invoices_tenant_isolation_update" ON public.invoices
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY "invoices_tenant_isolation_delete" ON public.invoices
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- Ensure anon has no access and service_role retains full backend access
REVOKE ALL ON public.clients, public.presets, public.studio_settings, public.invoices FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.clients, public.presets, public.studio_settings, public.invoices TO authenticated;
GRANT ALL ON public.clients, public.presets, public.studio_settings, public.invoices TO service_role;

-- Update status constraint to ensure all backend lifecycle states are permitted
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_status_check;
ALTER TABLE public.invoices
  ADD CONSTRAINT invoices_status_check
  CHECK (status IN ('Draft', 'Pending Approval', 'Sending', 'Sent', 'Paid', 'Overdue', 'Rejected'));
