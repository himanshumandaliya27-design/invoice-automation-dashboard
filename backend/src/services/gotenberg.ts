import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

function getGotenbergAuthHeaders(): Record<string, string> {
  if (env.GOTENBERG_BASIC_AUTH_USER && env.GOTENBERG_BASIC_AUTH_PASS) {
    const token = Buffer.from(
      `${env.GOTENBERG_BASIC_AUTH_USER}:${env.GOTENBERG_BASIC_AUTH_PASS}`,
      'utf8'
    ).toString('base64');
    return { Authorization: `Basic ${token}` };
  }
  return {};
}

/**
 * Converts a complete HTML string to an A4 PDF Buffer via Gotenberg 9 Chromium.
 * Uses only Gotenberg 9 fields: files (index.html), preferCssPageSize, printBackground.
 */
export async function convertHtmlToPdf(html: string): Promise<Buffer> {
  const form = new FormData();
  const blob = new Blob([html], { type: 'text/html; charset=utf-8' });
  form.append('files', blob, 'index.html');
  form.append('preferCssPageSize', 'true');
  form.append('printBackground', 'true');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);

  try {
    const response = await fetch(`${env.GOTENBERG_URL}/forms/chromium/convert/html`, {
      method: 'POST',
      headers: getGotenbergAuthHeaders(),
      body: form,
      signal: controller.signal,
    });

    if (!response.ok) {
      const bodyText = await response.text().catch(() => '');
      throw new Error(
        `Gotenberg PDF conversion failed (${response.status}): ${bodyText.slice(0, 300)}`
      );
    }

    const arrayBuffer = await response.arrayBuffer();
    const pdfBuffer = Buffer.from(arrayBuffer);
    if (pdfBuffer.length < 100) {
      throw new Error('Gotenberg returned an unexpectedly small PDF buffer');
    }
    return pdfBuffer;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Checks Gotenberg 9 `/health` endpoint without throwing.
 */
export async function checkGotenbergHealth(): Promise<'ok' | 'unreachable'> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3_000);
  try {
    const res = await fetch(`${env.GOTENBERG_URL}/health`, {
      method: 'GET',
      headers: getGotenbergAuthHeaders(),
      signal: controller.signal,
    });
    return res.ok ? 'ok' : 'unreachable';
  } catch (err) {
    logger.warn('Gotenberg health check unreachable', {
      gotenbergUrl: env.GOTENBERG_URL,
      message: err instanceof Error ? err.message : 'unknown error',
    });
    return 'unreachable';
  } finally {
    clearTimeout(timeout);
  }
}
