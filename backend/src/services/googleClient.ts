import { google, type drive_v3, type gmail_v1 } from 'googleapis';
import { env } from '../config/env.js';
import { decryptSecret } from '../lib/crypto.js';
import { logger } from '../lib/logger.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { GoogleNotConnectedError } from '../middleware/errorHandler.js';

export const GOOGLE_OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email',
] as const;

export const DEFAULT_DRIVE_FOLDER_NAME = 'Client Invoices';

export function createOAuth2Client() {
  return new google.auth.OAuth2(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.GOOGLE_REDIRECT_URI
  );
}

export interface OwnerGoogleClients {
  oauth2Client: InstanceType<typeof google.auth.OAuth2>;
  gmail: gmail_v1.Gmail;
  drive: drive_v3.Drive;
  googleEmail: string;
  gdriveFolderId: string | null;
  gdriveFolderName: string;
}

export function isInvalidGrantError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as {
    message?: string;
    code?: number | string;
    response?: { data?: { error?: string; error_description?: string } };
  };
  const errCode = obj.response?.data?.error;
  if (errCode === 'invalid_grant') return true;
  if (typeof obj.message === 'string' && obj.message.toLowerCase().includes('invalid_grant')) {
    return true;
  }
  return false;
}

/**
 * Deactivates an owner's Google integration row when refresh token is revoked/expired.
 */
export async function deactivateOwnerGoogleIntegration(ownerId: string): Promise<void> {
  const { error } = await supabaseAdmin
    .from('google_integrations')
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq('owner_id', ownerId);

  if (error) {
    logger.warn('Failed to deactivate revoked Google integration', {
      ownerId,
      message: error.message,
    });
  }
}

/**
 * Creates a "Client Invoices" folder in the owner's Google Drive via least-privilege drive.file scope.
 */
export async function ensureClientInvoicesFolder(
  drive: drive_v3.Drive,
  existingFolderId?: string | null,
  folderName = DEFAULT_DRIVE_FOLDER_NAME
): Promise<{ folderId: string; folderName: string }> {
  if (existingFolderId) {
    try {
      const check = await drive.files.get({
        fileId: existingFolderId,
        fields: 'id, name, trashed',
      });
      if (check.data.id && !check.data.trashed) {
        return {
          folderId: check.data.id,
          folderName: check.data.name || folderName,
        };
      }
    } catch {
      // Folder missing or inaccessible; create a fresh one below.
    }
  }

  const created = await drive.files.create({
    requestBody: {
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    },
    fields: 'id, name',
  });

  if (!created.data.id) {
    throw new Error('Google Drive did not return a folder ID when creating Client Invoices folder.');
  }

  return {
    folderId: created.data.id,
    folderName: created.data.name || folderName,
  };
}

/**
 * Quick non-API check confirming the owner has an active google_integrations record.
 */
export async function hasActiveGoogleConnection(ownerId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('google_integrations')
    .select('owner_id, is_active')
    .eq('owner_id', ownerId)
    .eq('is_active', true)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to verify Google integration status: ${error.message}`);
  }
  return Boolean(data?.is_active);
}

/**
 * Loads and decrypts the owner's refresh token, validates credentials, and returns
 * authenticated Gmail & Drive API clients scoped strictly to that owner.
 */
export async function getGoogleClientsForOwner(ownerId: string): Promise<OwnerGoogleClients> {
  const { data, error } = await supabaseAdmin
    .from('google_integrations')
    .select('owner_id, google_email, encrypted_refresh_token, gdrive_folder_id, gdrive_folder_name, is_active')
    .eq('owner_id', ownerId)
    .eq('is_active', true)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load Google integration: ${error.message}`);
  }
  if (!data || !data.encrypted_refresh_token) {
    throw new GoogleNotConnectedError(
      'Google Gmail & Drive not connected. Connect your account in Settings before sending invoices.'
    );
  }

  let refreshToken: string;
  try {
    refreshToken = decryptSecret(data.encrypted_refresh_token, env.TOKEN_ENCRYPTION_KEY);
  } catch (err) {
    logger.error('Failed to decrypt Google refresh token for owner', { ownerId, err });
    await deactivateOwnerGoogleIntegration(ownerId);
    throw new GoogleNotConnectedError(
      'Stored Google credentials could not be decrypted. Please reconnect Google in Settings.'
    );
  }

  const oauth2Client = createOAuth2Client();
  oauth2Client.setCredentials({ refresh_token: refreshToken });

  try {
    await oauth2Client.getAccessToken();
  } catch (err) {
    if (isInvalidGrantError(err)) {
      logger.warn('Google refresh token revoked (invalid_grant); deactivating owner integration', {
        ownerId,
      });
      await deactivateOwnerGoogleIntegration(ownerId);
      throw new GoogleNotConnectedError(
        'Your Google connection expired or was revoked. Please reconnect Google in Settings.'
      );
    }
    throw err;
  }

  const gmail = google.gmail({ version: 'v1', auth: oauth2Client });
  const drive = google.drive({ version: 'v3', auth: oauth2Client });

  return {
    oauth2Client,
    gmail,
    drive,
    googleEmail: data.google_email,
    gdriveFolderId: data.gdrive_folder_id ?? null,
    gdriveFolderName: data.gdrive_folder_name || DEFAULT_DRIVE_FOLDER_NAME,
  };
}
