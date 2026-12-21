import { Readable } from 'node:stream';
import type { drive_v3 } from 'googleapis';
import {
  deactivateOwnerGoogleIntegration,
  ensureClientInvoicesFolder,
  isInvalidGrantError,
} from './googleClient.js';
import { GoogleNotConnectedError } from '../middleware/errorHandler.js';
import { supabaseAdmin } from '../lib/supabase.js';

/**
 * Extracts a Google Drive file ID from common webViewLink or sharing URL formats.
 * Supports `/d/<id>/...` and `?id=<id>` / `&id=<id>`.
 */
export function extractDriveFileId(url: string | null | undefined): string | null {
  if (!url) return null;
  const pathMatch = /\/d\/([a-zA-Z0-9_-]+)/.exec(url);
  if (pathMatch?.[1]) return pathMatch[1];
  const queryMatch = /[?&]id=([a-zA-Z0-9_-]+)/.exec(url);
  if (queryMatch?.[1]) return queryMatch[1];
  return null;
}

/**
 * Uploads an invoice PDF Buffer into the owner's configured Google Drive folder.
 * Auto-creates "Client Invoices" if no folder exists yet and saves its ID.
 */
export async function uploadPdfToDrive(input: {
  drive: drive_v3.Drive;
  ownerId: string;
  folderId: string | null;
  filename: string;
  pdfBuffer: Buffer;
}): Promise<{ fileId: string; webViewLink: string }> {
  try {
    let targetFolderId = input.folderId;
    if (!targetFolderId) {
      const folder = await ensureClientInvoicesFolder(input.drive, null);
      targetFolderId = folder.folderId;
      await supabaseAdmin
        .from('google_integrations')
        .update({
          gdrive_folder_id: folder.folderId,
          gdrive_folder_name: folder.folderName,
          updated_at: new Date().toISOString(),
        })
        .eq('owner_id', input.ownerId);
    }

    const res = await input.drive.files.create({
      requestBody: {
        name: input.filename,
        parents: [targetFolderId],
      },
      media: {
        mimeType: 'application/pdf',
        body: Readable.from(input.pdfBuffer),
      },
      fields: 'id, webViewLink',
    });

    const fileId = res.data.id;
    if (!fileId) {
      throw new Error('Google Drive upload did not return a file ID');
    }
    const webViewLink =
      res.data.webViewLink || `https://drive.google.com/file/d/${fileId}/view`;

    return { fileId, webViewLink };
  } catch (err) {
    if (isInvalidGrantError(err)) {
      await deactivateOwnerGoogleIntegration(input.ownerId);
      throw new GoogleNotConnectedError(
        'Your Google connection expired or was revoked. Please reconnect Google in Settings.'
      );
    }
    throw err;
  }
}

/**
 * Downloads a PDF Buffer from Google Drive using fileId.
 * Returns null if the file is not found (404) so caller can re-render via Gotenberg.
 */
export async function downloadPdfFromDrive(
  drive: drive_v3.Drive,
  fileId: string
): Promise<Buffer | null> {
  try {
    const res = await drive.files.get(
      { fileId, alt: 'media' },
      { responseType: 'arraybuffer' }
    );
    const buf = Buffer.from(res.data as ArrayBuffer);
    return buf.length > 0 ? buf : null;
  } catch (err) {
    const status =
      (err as { code?: number; response?: { status?: number } })?.code ??
      (err as { response?: { status?: number } })?.response?.status;
    if (status === 404) {
      return null;
    }
    throw err;
  }
}
