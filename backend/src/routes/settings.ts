import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase.js';
import { HttpError } from '../middleware/errorHandler.js';
import { verifySupabaseJwt } from '../middleware/verifySupabaseJwt.js';
import { ensureStudioSettings } from '../services/invoiceSequence.js';
import { DEFAULT_DRIVE_FOLDER_NAME } from '../services/googleClient.js';

export const settingsRouter = Router();

const nullableText = (max = 500) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v === '' ? null : v));

const updateSettingsSchema = z.object({
  display_name: z.string().trim().min(1).max(200).optional(),
  email: z.string().trim().email().or(z.literal('')).optional(),
  address: nullableText(600),
  note: z.string().trim().max(2000).optional(),
  tagline: nullableText(300),
  payment_instructions: nullableText(1500),
  bank_account_holder: nullableText(200),
  bank_account_number: nullableText(100),
  bank_ifsc_code: nullableText(40),
  bank_name: nullableText(200),
  bank_branch: nullableText(200),
  invoice_prefix: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
  numbering_mode: z.enum(['indian_fy', 'calendar_year']).optional(),
  starting_sequence: z.coerce.number().int().min(0).max(999999).optional(),
  default_currency: z
    .string()
    .trim()
    .length(3)
    .transform((v) => v.toUpperCase())
    .optional(),
  default_document_type: z.string().trim().min(1).max(80).optional(),
  approval_threshold: z.coerce.number().min(0).max(100_000_000).nullable().optional(),
  dunning_enabled: z.boolean().optional(),
  invoice_style: z
    .object({
      template_mode: z.enum(['minimalist', 'bank_proforma', 'blank']).optional(),
      show_bank_details: z.boolean().optional(),
      accent_color: z
        .string()
        .trim()
        .regex(/^#[0-9a-fA-F]{3,8}$/)
        .optional(),
      footer_note: z.string().trim().max(1000).optional(),
    })
    .passthrough()
    .optional(),
});

async function getSafeGoogleStatus(ownerId: string) {
  const { data } = await supabaseAdmin
    .from('google_integrations')
    .select('google_email, gdrive_folder_id, gdrive_folder_name, connected_at, is_active')
    .eq('owner_id', ownerId)
    .maybeSingle();

  if (!data || !data.is_active) {
    return {
      connected: false,
      googleEmail: null,
      gdriveFolderId: null,
      gdriveFolderName: null,
      connectedAt: null,
    };
  }
  return {
    connected: true,
    googleEmail: data.google_email,
    gdriveFolderId: data.gdrive_folder_id ?? null,
    gdriveFolderName: data.gdrive_folder_name ?? DEFAULT_DRIVE_FOLDER_NAME,
    connectedAt: data.connected_at ?? null,
  };
}

settingsRouter.get('/', verifySupabaseJwt, async (req, res) => {
  const ownerId = req.user!.id;
  const [settings, googleConnection] = await Promise.all([
    ensureStudioSettings(ownerId, req.user?.email ?? ''),
    getSafeGoogleStatus(ownerId),
  ]);

  res.status(200).json({
    settings,
    googleConnection,
  });
});

settingsRouter.put('/', verifySupabaseJwt, async (req, res) => {
  const ownerId = req.user!.id;
  const body = updateSettingsSchema.parse(req.body);
  const current = await ensureStudioSettings(ownerId, req.user?.email ?? '');

  const mergedStyle = {
    ...(current.invoice_style ?? {}),
    ...(body.invoice_style ?? {}),
  };

  // Keep user_profile JSON synced for backwards compatibility with existing dashboard readers
  const existingUserProfile = (current.user_profile ?? {}) as Record<string, unknown>;
  const syncedUserProfile = {
    ...existingUserProfile,
    name: body.display_name ?? current.display_name,
    email: body.email ?? current.email,
    address: body.address !== undefined ? body.address : current.address,
    bank_account_holder:
      body.bank_account_holder !== undefined
        ? body.bank_account_holder
        : current.bank_account_holder,
    bank_account_number:
      body.bank_account_number !== undefined
        ? body.bank_account_number
        : current.bank_account_number,
    bank_ifsc_code:
      body.bank_ifsc_code !== undefined ? body.bank_ifsc_code : current.bank_ifsc_code,
    bank_name: body.bank_name !== undefined ? body.bank_name : current.bank_name,
    bank_branch: body.bank_branch !== undefined ? body.bank_branch : current.bank_branch,
  };

  const updatePayload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
    invoice_style: mergedStyle,
    user_profile: syncedUserProfile,
  };

  const assignIfDefined = <K extends keyof typeof body>(key: K) => {
    if (body[key] !== undefined) {
      updatePayload[key] = body[key];
    }
  };

  assignIfDefined('display_name');
  assignIfDefined('email');
  assignIfDefined('address');
  assignIfDefined('note');
  assignIfDefined('tagline');
  assignIfDefined('payment_instructions');
  assignIfDefined('bank_account_holder');
  assignIfDefined('bank_account_number');
  assignIfDefined('bank_ifsc_code');
  assignIfDefined('bank_name');
  assignIfDefined('bank_branch');
  assignIfDefined('invoice_prefix');
  assignIfDefined('numbering_mode');
  assignIfDefined('starting_sequence');
  assignIfDefined('default_currency');
  assignIfDefined('default_document_type');
  assignIfDefined('approval_threshold');
  assignIfDefined('dunning_enabled');

  const { data: updated, error } = await supabaseAdmin
    .from('studio_settings')
    .update(updatePayload)
    .eq('owner_id', ownerId)
    .select('*')
    .single();

  if (error || !updated) {
    throw new HttpError(500, 'DB_ERROR', `Failed to save settings: ${error?.message ?? 'unknown'}`);
  }

  const googleConnection = await getSafeGoogleStatus(ownerId);
  res.status(200).json({
    settings: updated,
    googleConnection,
  });
});
