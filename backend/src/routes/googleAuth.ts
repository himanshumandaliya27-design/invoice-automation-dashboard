import { Router } from 'express';
import { google } from 'googleapis';
import { z } from 'zod';
import { env } from '../config/env.js';
import {
  decryptSecret,
  encryptSecret,
  signOAuthState,
  verifyOAuthState,
} from '../lib/crypto.js';
import { logger } from '../lib/logger.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { HttpError } from '../middleware/errorHandler.js';
import { verifySupabaseJwt } from '../middleware/verifySupabaseJwt.js';
import {
  createOAuth2Client,
  DEFAULT_DRIVE_FOLDER_NAME,
  ensureClientInvoicesFolder,
  GOOGLE_OAUTH_SCOPES,
} from '../services/googleClient.js';

export const googleAuthRouter = Router();

const folderSchema = z.object({
  gdriveFolderId: z.string().trim().min(1).max(200),
  gdriveFolderName: z.string().trim().min(1).max(200).optional(),
});

/**
 * POST /api/v1/auth/google/connect
 * JWT-protected so Supabase JWT is never passed in a query string.
 */
googleAuthRouter.post('/connect', verifySupabaseJwt, (req, res) => {
  const ownerId = req.user!.id;
  const state = signOAuthState(ownerId, env.APPROVAL_HMAC_SECRET);
  const oauth2 = createOAuth2Client();

  const authUrl = oauth2.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: true,
    scope: [...GOOGLE_OAUTH_SCOPES],
    state,
  });

  res.status(200).json({ authUrl });
});

/**
 * GET /api/v1/auth/google/callback
 * Verifies HMAC-signed state, exchanges code, auto-creates "Client Invoices" folder,
 * encrypts refresh_token with AES-256-GCM, and redirects back to Settings.
 */
googleAuthRouter.get('/callback', async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const oauthError = typeof req.query.error === 'string' ? req.query.error : '';

  if (oauthError) {
    res.redirect(`${env.FRONTEND_URL}/settings?google=denied`);
    return;
  }

  const verified = verifyOAuthState(state, env.APPROVAL_HMAC_SECRET);
  if (!verified || !code) {
    res.redirect(`${env.FRONTEND_URL}/settings?google=invalid_state`);
    return;
  }

  try {
    const oauth2 = createOAuth2Client();
    const { tokens } = await oauth2.getToken(code);

    if (!tokens.refresh_token) {
      res.redirect(`${env.FRONTEND_URL}/settings?google=missing_refresh_token`);
      return;
    }

    oauth2.setCredentials(tokens);

    const oauth2Api = google.oauth2({ version: 'v2', auth: oauth2 });
    const userInfo = await oauth2Api.userinfo.get();
    const googleEmail = userInfo.data.email;
    if (!googleEmail) {
      res.redirect(`${env.FRONTEND_URL}/settings?google=error`);
      return;
    }

    const { data: existing } = await supabaseAdmin
      .from('google_integrations')
      .select('gdrive_folder_id, gdrive_folder_name')
      .eq('owner_id', verified.ownerId)
      .maybeSingle();

    const drive = google.drive({ version: 'v3', auth: oauth2 });
    const folder = await ensureClientInvoicesFolder(
      drive,
      existing?.gdrive_folder_id ?? null,
      existing?.gdrive_folder_name || DEFAULT_DRIVE_FOLDER_NAME
    );

    const encryptedRefreshToken = encryptSecret(
      tokens.refresh_token,
      env.TOKEN_ENCRYPTION_KEY
    );

    const grantedScopes = tokens.scope
      ? tokens.scope.split(/\s+/).filter(Boolean)
      : [...GOOGLE_OAUTH_SCOPES];

    const { error: upsertErr } = await supabaseAdmin
      .from('google_integrations')
      .upsert(
        {
          owner_id: verified.ownerId,
          google_email: googleEmail,
          encrypted_refresh_token: encryptedRefreshToken,
          gdrive_folder_id: folder.folderId,
          gdrive_folder_name: folder.folderName,
          scopes: grantedScopes,
          connected_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          is_active: true,
        },
        { onConflict: 'owner_id' }
      );

    if (upsertErr) {
      logger.error('Failed to store Google integration', {
        ownerId: verified.ownerId,
        message: upsertErr.message,
      });
      res.redirect(`${env.FRONTEND_URL}/settings?google=error`);
      return;
    }

    res.redirect(`${env.FRONTEND_URL}/settings?google=connected`);
  } catch (err) {
    logger.error('Google OAuth callback failed', {
      ownerId: verified.ownerId,
      err,
    });
    res.redirect(`${env.FRONTEND_URL}/settings?google=error`);
  }
});

/**
 * GET /api/v1/auth/google/status
 * Returns non-secret connection status (never exposes refresh tokens).
 */
googleAuthRouter.get('/status', verifySupabaseJwt, async (req, res) => {
  const ownerId = req.user!.id;
  const { data, error } = await supabaseAdmin
    .from('google_integrations')
    .select('google_email, gdrive_folder_id, gdrive_folder_name, connected_at, is_active')
    .eq('owner_id', ownerId)
    .maybeSingle();

  if (error) {
    throw new HttpError(500, 'DB_ERROR', 'Failed to read Google connection status.');
  }

  if (!data || !data.is_active) {
    res.status(200).json({
      connected: false,
      googleEmail: null,
      gdriveFolderId: null,
      gdriveFolderName: null,
      connectedAt: null,
    });
    return;
  }

  res.status(200).json({
    connected: true,
    googleEmail: data.google_email,
    gdriveFolderId: data.gdrive_folder_id ?? null,
    gdriveFolderName: data.gdrive_folder_name ?? DEFAULT_DRIVE_FOLDER_NAME,
    connectedAt: data.connected_at ?? null,
  });
});

/**
 * PATCH /api/v1/auth/google/folder
 */
googleAuthRouter.patch('/folder', verifySupabaseJwt, async (req, res) => {
  const ownerId = req.user!.id;
  const body = folderSchema.parse(req.body);

  const { data, error } = await supabaseAdmin
    .from('google_integrations')
    .update({
      gdrive_folder_id: body.gdriveFolderId,
      ...(body.gdriveFolderName ? { gdrive_folder_name: body.gdriveFolderName } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('owner_id', ownerId)
    .eq('is_active', true)
    .select('google_email, gdrive_folder_id, gdrive_folder_name, connected_at')
    .maybeSingle();

  if (error) {
    throw new HttpError(500, 'DB_ERROR', 'Failed to update Drive folder.');
  }
  if (!data) {
    throw new HttpError(409, 'GOOGLE_NOT_CONNECTED', 'Connect Google in Settings first.');
  }

  res.status(200).json({
    connected: true,
    googleEmail: data.google_email,
    gdriveFolderId: data.gdrive_folder_id,
    gdriveFolderName: data.gdrive_folder_name,
    connectedAt: data.connected_at,
  });
});

/**
 * POST /api/v1/auth/google/disconnect
 * Best-effort token revocation via Google revoke endpoint + delete row.
 */
googleAuthRouter.post('/disconnect', verifySupabaseJwt, async (req, res) => {
  const ownerId = req.user!.id;

  const { data } = await supabaseAdmin
    .from('google_integrations')
    .select('encrypted_refresh_token')
    .eq('owner_id', ownerId)
    .maybeSingle();

  if (data?.encrypted_refresh_token) {
    try {
      const refreshToken = decryptSecret(
        data.encrypted_refresh_token,
        env.TOKEN_ENCRYPTION_KEY
      );
      const oauth2 = createOAuth2Client();
      await oauth2.revokeToken(refreshToken);
    } catch (err) {
      logger.warn('Best-effort Google token revoke failed during disconnect', {
        ownerId,
        message: err instanceof Error ? err.message : 'unknown error',
      });
    }
  }

  const { error } = await supabaseAdmin
    .from('google_integrations')
    .delete()
    .eq('owner_id', ownerId);

  if (error) {
    throw new HttpError(500, 'DB_ERROR', 'Failed to disconnect Google account.');
  }

  res.status(200).json({ disconnected: true });
});
