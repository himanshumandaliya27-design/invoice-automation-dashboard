import type { gmail_v1 } from 'googleapis';
import { deactivateOwnerGoogleIntegration, isInvalidGrantError } from './googleClient.js';
import { GoogleNotConnectedError } from '../middleware/errorHandler.js';

export interface EmailAttachment {
  filename: string;
  mimeType: string;
  content: Buffer;
}

export interface SendGmailInput {
  gmail: gmail_v1.Gmail;
  ownerId: string;
  fromEmail: string;
  fromName?: string;
  toEmail: string;
  subject: string;
  htmlBody: string;
  attachment?: EmailAttachment;
}

function encodeMimeHeader(value: string): string {
  // Strip CR/LF to prevent header injection attacks
  const clean = value.replace(/[\r\n]+/g, ' ').trim();
  if (/^[\x20-\x7E]*$/.test(clean)) {
    return clean;
  }
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

function chunkBase64(b64: string): string {
  return b64.match(/.{1,76}/g)?.join('\r\n') ?? b64;
}

function sanitizeEmailAddress(addr: string): string {
  const clean = addr.replace(/[\r\n<>]+/g, '').trim();
  if (!clean || !clean.includes('@')) {
    throw new Error(`Invalid email address: "${addr}"`);
  }
  return clean;
}

function buildRawMimeMessage(input: SendGmailInput): string {
  const to = sanitizeEmailAddress(input.toEmail);
  const fromAddr = sanitizeEmailAddress(input.fromEmail);
  const safeFromName = input.fromName
    ? encodeMimeHeader(input.fromName.replace(/["<>]/g, ''))
    : '';
  const fromHeader = safeFromName ? `${safeFromName} <${fromAddr}>` : fromAddr;
  const subjectHeader = encodeMimeHeader(input.subject);

  if (!input.attachment) {
    const headers = [
      `From: ${fromHeader}`,
      `To: ${to}`,
      `Subject: ${subjectHeader}`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
    ];
    return `${headers.join('\r\n')}\r\n\r\n${chunkBase64(
      Buffer.from(input.htmlBody, 'utf8').toString('base64')
    )}`;
  }

  const boundary = `cutroom_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const safeFilename = input.attachment.filename.replace(/[\r\n"\\]+/g, '_');

  const lines = [
    `From: ${fromHeader}`,
    `To: ${to}`,
    `Subject: ${subjectHeader}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    chunkBase64(Buffer.from(input.htmlBody, 'utf8').toString('base64')),
    '',
    `--${boundary}`,
    `Content-Type: ${input.attachment.mimeType}; name="${safeFilename}"`,
    `Content-Disposition: attachment; filename="${safeFilename}"`,
    'Content-Transfer-Encoding: base64',
    '',
    chunkBase64(input.attachment.content.toString('base64')),
    '',
    `--${boundary}--`,
  ];

  return lines.join('\r\n');
}

/**
 * Sends an RFC 2822 MIME HTML email (with optional PDF Buffer attachment) via the owner's Gmail API.
 */
export async function sendGmailMessage(
  input: SendGmailInput
): Promise<{ gmailMessageId: string }> {
  const rawMime = buildRawMimeMessage(input);
  const encoded = Buffer.from(rawMime, 'utf8').toString('base64url');

  try {
    const res = await input.gmail.users.messages.send({
      userId: 'me',
      requestBody: { raw: encoded },
    });
    return {
      gmailMessageId: res.data.id ?? '',
    };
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
