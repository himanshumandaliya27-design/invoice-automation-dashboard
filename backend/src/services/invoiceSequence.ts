import { supabaseAdmin } from '../lib/supabase.js';
import type { NumberingMode, StudioSettingsRow } from '../types.js';
import { getCalendarYear, getIndianFinancialYear } from './invoiceMath.js';

export interface DuplicateInvoiceMatch {
  invoice_id: string;
  invoice_number: string;
  status: string;
  pdf_drive_url: string | null;
}

export interface AllocatedSequence {
  invoiceNumber: string;
  financialYear: string;
  sequenceNumber: number;
  paymentCommunication: string;
}

/**
 * Ensures a studio_settings row exists for the authenticated ownerId and returns it.
 * Auto-upserts safe defaults so brand-new clients always have working settings.
 */
export async function ensureStudioSettings(
  ownerId: string,
  fallbackEmail = ''
): Promise<StudioSettingsRow> {
  const { data: existing, error: fetchErr } = await supabaseAdmin
    .from('studio_settings')
    .select('*')
    .eq('owner_id', ownerId)
    .maybeSingle();

  if (fetchErr) {
    throw new Error(`Failed to load studio_settings: ${fetchErr.message}`);
  }
  if (existing) {
    return existing as StudioSettingsRow;
  }

  const defaults: Partial<StudioSettingsRow> = {
    owner_id: ownerId,
    display_name: fallbackEmail ? fallbackEmail.split('@')[0] || 'Studio' : 'Studio',
    email: fallbackEmail,
    note: '',
    invoice_style: {
      template_mode: 'bank_proforma',
      show_bank_details: true,
      accent_color: '#111111',
    },
    address: null,
    bank_account_holder: null,
    bank_account_number: null,
    bank_ifsc_code: null,
    bank_name: null,
    bank_branch: null,
    invoice_prefix: 'INV',
    numbering_mode: 'indian_fy',
    starting_sequence: 0,
    default_currency: 'INR',
    default_document_type: 'Proforma Invoice',
    approval_threshold: null,
    dunning_enabled: true,
    tagline: 'Editorial · Color Grade · Sound Design',
    payment_instructions: null,
  };

  const { data: created, error: insertErr } = await supabaseAdmin
    .from('studio_settings')
    .upsert(defaults, { onConflict: 'owner_id' })
    .select('*')
    .single();

  if (insertErr || !created) {
    throw new Error(`Failed to initialize studio_settings: ${insertErr?.message ?? 'unknown'}`);
  }
  return created as StudioSettingsRow;
}

/**
 * Checks per-owner idempotency for incoming invoice creation requests.
 * Excludes the supplied draft invoice_id when promoting an existing Draft row.
 */
export async function findProcessedDuplicate(
  ownerId: string,
  idempotencyKey: string,
  excludeDraftId?: string
): Promise<DuplicateInvoiceMatch | null> {
  let query = supabaseAdmin
    .from('invoices')
    .select('invoice_id, invoice_number, status, pdf_drive_url')
    .eq('owner_id', ownerId)
    .eq('idempotency_key', idempotencyKey);

  if (excludeDraftId) {
    query = query.neq('invoice_id', excludeDraftId);
  }

  const { data, error } = await query.maybeSingle();
  if (error) {
    throw new Error(`Idempotency lookup failed: ${error.message}`);
  }
  if (!data || data.status === 'Draft') {
    return null;
  }
  return data as DuplicateInvoiceMatch;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractSequenceFromInvoiceNumber(
  invoiceNumber: string,
  prefix: string,
  period: string,
  mode: NumberingMode
): number {
  const escapedPrefix = escapeRegExp(prefix);
  const escapedPeriod = escapeRegExp(period);
  const pattern =
    mode === 'indian_fy'
      ? new RegExp(`^${escapedPrefix}/${escapedPeriod}/(\\d+)$`, 'i')
      : new RegExp(`^${escapedPrefix}-${escapedPeriod}-(\\d+)$`, 'i');

  const match = pattern.exec(invoiceNumber.trim());
  if (!match?.[1]) return 0;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Allocates the next per-owner invoice number for the Indian Financial Year (Apr-Mar)
 * or Calendar Year, honoring `studio_settings.starting_sequence`.
 */
export async function allocateNextInvoiceNumber(
  ownerId: string,
  issueDate: string,
  settings: StudioSettingsRow,
  excludeInvoiceId?: string
): Promise<AllocatedSequence> {
  const mode: NumberingMode =
    settings.numbering_mode === 'calendar_year' ? 'calendar_year' : 'indian_fy';
  const rawPrefix = (settings.invoice_prefix || 'INV').trim().toUpperCase();
  const prefix = rawPrefix.replace(/[^A-Z0-9_-]/g, '') || 'INV';
  const period =
    mode === 'indian_fy'
      ? getIndianFinancialYear(issueDate)
      : getCalendarYear(issueDate);

  let query = supabaseAdmin
    .from('invoices')
    .select('invoice_id, invoice_number, financial_year, sequence_number')
    .eq('owner_id', ownerId);

  if (excludeInvoiceId) {
    query = query.neq('invoice_id', excludeInvoiceId);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(`Failed to fetch owner invoice sequences: ${error.message}`);
  }

  let maxExistingSeq = 0;
  for (const row of data ?? []) {
    if (
      row.financial_year === period &&
      typeof row.sequence_number === 'number' &&
      Number.isFinite(row.sequence_number)
    ) {
      maxExistingSeq = Math.max(maxExistingSeq, row.sequence_number);
    }
    if (typeof row.invoice_number === 'string') {
      const parsed = extractSequenceFromInvoiceNumber(
        row.invoice_number,
        prefix,
        period,
        mode
      );
      maxExistingSeq = Math.max(maxExistingSeq, parsed);
    }
  }

  const startingSeq = Math.max(0, Math.floor(Number(settings.starting_sequence ?? 0) || 0));
  const nextSeq = Math.max(maxExistingSeq, startingSeq) + 1;
  const padded = String(nextSeq).padStart(4, '0');
  const invoiceNumber =
    mode === 'indian_fy' ? `${prefix}/${period}/${padded}` : `${prefix}-${period}-${padded}`;

  return {
    invoiceNumber,
    financialYear: period,
    sequenceNumber: nextSeq,
    paymentCommunication: invoiceNumber,
  };
}
