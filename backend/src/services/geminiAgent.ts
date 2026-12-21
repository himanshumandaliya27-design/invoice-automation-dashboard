import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import type { InvoiceRow, RiskLevel, StudioSettingsRow } from '../types.js';
import { escapeHtml } from './invoiceHtml.js';
import { formatCurrency, formatDisplayDate } from './invoiceMath.js';

const ai = new GoogleGenAI({
  apiKey: env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const anomalyResultSchema = z.object({
  anomaly_detected: z.boolean(),
  risk_level: z.enum(['low', 'medium', 'high']),
  reason: z.string().min(1).max(600),
});

const emailDraftSchema = z.object({
  email_subject: z.string().min(1).max(200),
  email_html_body: z.string().min(1).max(12_000),
});

export interface AnomalyAuditResult {
  anomaly_detected: boolean;
  risk_level: RiskLevel;
  reason: string;
}

export interface EmailDraftResult {
  email_subject: string;
  email_html_body: string;
}

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced?.[1] ? fenced[1].trim() : trimmed;
}

function parseJsonStrict<T>(rawText: string | undefined, schema: z.ZodType<T>): T {
  if (!rawText) {
    throw new Error('Gemini returned empty output_text');
  }
  const cleaned = stripCodeFences(rawText);
  const parsed: unknown = JSON.parse(cleaned);
  return schema.parse(parsed);
}

/**
 * Currency-aware anomaly audit for outgoing invoices using Gemini Interactions API.
 * Never performs arithmetic — only inspects pre-calculated deterministic numbers.
 */
export async function auditInvoiceAnomaly(input: {
  invoiceNumber: string;
  currency: string;
  clientName: string;
  clientCompany: string | null;
  clientEmail: string;
  projectContext: string | null;
  lineItems: Array<{ description: string; quantity: number; unit_price: number; line_total: number }>;
  subtotal: number;
  discount: number;
  discountPct: number;
  taxRate: number;
  taxAmount: number;
  grandTotal: number;
  grandTotalFormatted: string;
  issueDate: string;
  dueDate: string;
}): Promise<AnomalyAuditResult> {
  const isInr = input.currency.toUpperCase() === 'INR';
  const sanityRange = isInr
    ? 'INR single edit/line item sanity range: flag ₹0, < ₹200, or > ₹2,50,000 without clear project context.'
    : `${input.currency.toUpperCase()} single edit/line item sanity range: flag 0, < 10, or > 5,000 without clear project context.`;

  const systemInstruction = [
    'You are an invoice risk & QA reviewer for a freelance video editing & creative studio.',
    'All monetary math has already been computed deterministically. Never recalculate or change any number.',
    'Inspect for anomalies ONLY:',
    `1. Price outliers (${sanityRange})`,
    '2. Discount above 30% of subtotal',
    '3. Duplicate or near-duplicate line item descriptions',
    '4. Missing client company AND vague/empty project_context',
    '5. Suspicious or zero-value invoices',
    'Do NOT flag normal INR studio invoices (e.g., ₹10,000–₹1,50,000) simply because the numeric value exceeds 1,000.',
    'Return strict JSON with anomaly_detected (boolean), risk_level ("low" | "medium" | "high"), and concise reason (string).',
  ].join('\n');

  try {
    const interaction = await ai.interactions.create({
      model: env.GEMINI_MODEL,
      system_instruction: systemInstruction,
      input: JSON.stringify(input),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            anomaly_detected: { type: 'boolean' },
            risk_level: { type: 'string', enum: ['low', 'medium', 'high'] },
            reason: { type: 'string' },
          },
          required: ['anomaly_detected', 'risk_level', 'reason'],
        },
      },
    });

    return parseJsonStrict(interaction.output_text, anomalyResultSchema);
  } catch (err) {
    logger.warn('Gemini anomaly audit failed; applying safe fallback', {
      invoiceNumber: input.invoiceNumber,
      message: err instanceof Error ? err.message : 'unknown error',
    });
    return {
      anomaly_detected: false,
      risk_level: 'low',
      reason: 'Automated anomaly check unavailable; proceeded under threshold.',
    };
  }
}

function buildFallbackClientEmail(
  invoice: InvoiceRow,
  settings: StudioSettingsRow
): EmailDraftResult {
  const studioName = settings.display_name || 'Our Studio';
  const currency = (invoice.currency || 'INR').toUpperCase();
  const totalFmt = formatCurrency(Number(invoice.grand_total), currency);
  const dueFmt = formatDisplayDate(invoice.due_date, currency);
  const docType = invoice.document_type || 'Invoice';
  const ref = invoice.payment_communication || invoice.invoice_number;

  return {
    email_subject: `${docType} ${invoice.invoice_number} — ${studioName} (${totalFmt})`,
    email_html_body: `
      <div style="font-family: 'Inter', Arial, sans-serif; color: #18181b; line-height: 1.6; font-size: 14px; max-width: 600px;">
        <p>Hi ${escapeHtml(invoice.client_name)},</p>
        <p>Here is <strong>${escapeHtml(docType)} ${escapeHtml(invoice.invoice_number)}</strong>${invoice.project_context ? ` for <em>${escapeHtml(invoice.project_context)}</em>` : ''}.</p>
        <table style="border-collapse: collapse; margin: 16px 0; width: 100%; border: 1px solid #e4e4e7;">
          <tr>
            <td style="padding: 10px 12px; color: #52525b; border-bottom: 1px solid #e4e4e7;">Amount Due</td>
            <td style="padding: 10px 12px; font-weight: 700; text-align: right; border-bottom: 1px solid #e4e4e7;">${escapeHtml(totalFmt)}</td>
          </tr>
          <tr>
            <td style="padding: 10px 12px; color: #52525b; border-bottom: 1px solid #e4e4e7;">Due Date</td>
            <td style="padding: 10px 12px; text-align: right; border-bottom: 1px solid #e4e4e7;">${escapeHtml(dueFmt)}</td>
          </tr>
          <tr>
            <td style="padding: 10px 12px; color: #52525b;">Payment Reference</td>
            <td style="padding: 10px 12px; font-family: monospace; text-align: right;">${escapeHtml(ref)}</td>
          </tr>
        </table>
        <p>The PDF copy is attached to this email. Let me know if you need any clarification or updated billing info.</p>
        <p style="margin-top: 20px;">Best,<br /><strong>${escapeHtml(studioName)}</strong></p>
      </div>
    `.trim(),
  };
}

/**
 * Drafts a warm, concise client invoice email via Gemini Interactions API.
 * Strictly forbids altering any figures or using stiff boilerplate cliches.
 */
export async function draftClientEmail(
  invoice: InvoiceRow,
  settings: StudioSettingsRow
): Promise<EmailDraftResult> {
  const currency = (invoice.currency || 'INR').toUpperCase();
  const totalFmt = formatCurrency(Number(invoice.grand_total), currency);
  const dueFmt = formatDisplayDate(invoice.due_date, currency);
  const studioName = settings.display_name || 'Studio';

  const systemInstruction = [
    `You write concise, warm client billing emails on behalf of "${studioName}".`,
    'Strict rules:',
    '- NEVER use stiff clichés like "Please find attached" or "I hope this email finds you well".',
    '- NEVER alter, round, or invent any monetary figures, dates, or invoice numbers.',
    '- Keep the email short, friendly, and clear (under 140 words in body prose).',
    '- Output clean inline-styled HTML safe for Gmail (no <html>/<head>/<body>/<script> tags).',
    '- Mention the PDF copy is included, the exact formatted total, due date, and payment reference.',
  ].join('\n');

  const payload = {
    studio_name: studioName,
    client_name: invoice.client_name,
    client_company: invoice.client_company,
    project_context: invoice.project_context,
    document_type: invoice.document_type || 'Invoice',
    invoice_number: invoice.invoice_number,
    payment_reference: invoice.payment_communication || invoice.invoice_number,
    grand_total_formatted: totalFmt,
    due_date_formatted: dueFmt,
    currency,
  };

  try {
    const interaction = await ai.interactions.create({
      model: env.GEMINI_MODEL,
      system_instruction: systemInstruction,
      input: JSON.stringify(payload),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            email_subject: { type: 'string' },
            email_html_body: { type: 'string' },
          },
          required: ['email_subject', 'email_html_body'],
        },
      },
    });

    const draft = parseJsonStrict(interaction.output_text, emailDraftSchema);
    if (!draft.email_html_body.includes(totalFmt) && !draft.email_html_body.includes(invoice.invoice_number)) {
      logger.warn('Gemini email draft omitted exact invoice number/total; using deterministic fallback', {
        invoiceNumber: invoice.invoice_number,
      });
      return buildFallbackClientEmail(invoice, settings);
    }
    return draft;
  } catch (err) {
    logger.warn('Gemini client email draft failed; using deterministic fallback', {
      invoiceNumber: invoice.invoice_number,
      message: err instanceof Error ? err.message : 'unknown error',
    });
    return buildFallbackClientEmail(invoice, settings);
  }
}

/**
 * Drafts a friendly Stage 1 overdue reminder (polite_1).
 */
export async function draftStage1Reminder(
  invoice: InvoiceRow,
  settings: StudioSettingsRow,
  daysOverdue: number
): Promise<EmailDraftResult> {
  const currency = (invoice.currency || 'INR').toUpperCase();
  const totalFmt = formatCurrency(Number(invoice.grand_total), currency);
  const dueFmt = formatDisplayDate(invoice.due_date, currency);
  const studioName = settings.display_name || 'Studio';

  const fallback: EmailDraftResult = {
    email_subject: `Quick nudge: ${invoice.invoice_number} (${totalFmt})`,
    email_html_body: `
      <div style="font-family: 'Inter', Arial, sans-serif; color: #18181b; line-height: 1.6; font-size: 14px; max-width: 600px;">
        <p>Hi ${escapeHtml(invoice.client_name)},</p>
        <p>Just a quick, friendly reminder that invoice <strong>${escapeHtml(invoice.invoice_number)}</strong> for <strong>${escapeHtml(totalFmt)}</strong> passed its due date (${escapeHtml(dueFmt)} — ${escapeHtml(daysOverdue)} day${daysOverdue === 1 ? '' : 's'} ago).</p>
        <p>If payment is already on its way, feel free to ignore this note. Otherwise, let me know when it is scheduled or if you need a fresh copy of the invoice.</p>
        <p style="margin-top: 20px;">Thanks so much,<br /><strong>${escapeHtml(studioName)}</strong></p>
      </div>
    `.trim(),
  };

  try {
    const interaction = await ai.interactions.create({
      model: env.GEMINI_MODEL,
      system_instruction: [
        `Write a brief, warm, respectful first overdue reminder for "${studioName}".`,
        'Do NOT alter invoice number, exact formatted amount, due date, or days overdue.',
        'Do NOT use stiff clichés or aggressive wording. Keep it under 110 words.',
        'Return inline-styled HTML fragment only (no <script> or <html> wrapper).',
      ].join('\n'),
      input: JSON.stringify({
        client_name: invoice.client_name,
        invoice_number: invoice.invoice_number,
        project_context: invoice.project_context,
        grand_total_formatted: totalFmt,
        due_date_formatted: dueFmt,
        days_overdue: daysOverdue,
      }),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            email_subject: { type: 'string' },
            email_html_body: { type: 'string' },
          },
          required: ['email_subject', 'email_html_body'],
        },
      },
    });

    const draft = parseJsonStrict(interaction.output_text, emailDraftSchema);
    if (!draft.email_html_body.includes(invoice.invoice_number)) {
      return fallback;
    }
    return draft;
  } catch (err) {
    logger.warn('Gemini Stage 1 reminder failed; using fallback', {
      invoiceNumber: invoice.invoice_number,
      message: err instanceof Error ? err.message : 'unknown error',
    });
    return fallback;
  }
}

/**
 * Drafts a firm, professional Stage 7 overdue follow-up (firm_7).
 */
export async function draftStage7Reminder(
  invoice: InvoiceRow,
  settings: StudioSettingsRow,
  daysOverdue: number
): Promise<EmailDraftResult> {
  const currency = (invoice.currency || 'INR').toUpperCase();
  const totalFmt = formatCurrency(Number(invoice.grand_total), currency);
  const dueFmt = formatDisplayDate(invoice.due_date, currency);
  const studioName = settings.display_name || 'Studio';

  const fallback: EmailDraftResult = {
    email_subject: `Overdue Notice: ${invoice.invoice_number} — ${totalFmt} (${daysOverdue} days past due)`,
    email_html_body: `
      <div style="font-family: 'Inter', Arial, sans-serif; color: #18181b; line-height: 1.6; font-size: 14px; max-width: 600px;">
        <p>Hi ${escapeHtml(invoice.client_name)},</p>
        <p>Following up on invoice <strong>${escapeHtml(invoice.invoice_number)}</strong> for <strong>${escapeHtml(totalFmt)}</strong>, which was due on <strong>${escapeHtml(dueFmt)}</strong> and is now <strong>${escapeHtml(daysOverdue)} days overdue</strong>.</p>
        <p>A PDF copy of the invoice is attached for quick processing. Please share an update on the expected payment date or reply here if anything is holding it up on your end.</p>
        <p style="margin-top: 20px;">Best regards,<br /><strong>${escapeHtml(studioName)}</strong></p>
      </div>
    `.trim(),
  };

  try {
    const interaction = await ai.interactions.create({
      model: env.GEMINI_MODEL,
      system_instruction: [
        `Write a firm yet professional 7-day overdue payment follow-up email for "${studioName}".`,
        'Do NOT alter invoice number, exact formatted amount, due date, or days overdue.',
        'Mention the PDF copy is attached for easy processing and ask for a confirmed payment date.',
        'Do NOT threaten legal action or use harsh/insulting language. Keep it under 125 words.',
        'Return inline-styled HTML fragment only (no <script> or <html> wrapper).',
      ].join('\n'),
      input: JSON.stringify({
        client_name: invoice.client_name,
        invoice_number: invoice.invoice_number,
        project_context: invoice.project_context,
        grand_total_formatted: totalFmt,
        due_date_formatted: dueFmt,
        days_overdue: daysOverdue,
      }),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            email_subject: { type: 'string' },
            email_html_body: { type: 'string' },
          },
          required: ['email_subject', 'email_html_body'],
        },
      },
    });

    const draft = parseJsonStrict(interaction.output_text, emailDraftSchema);
    if (!draft.email_html_body.includes(invoice.invoice_number)) {
      return fallback;
    }
    return draft;
  } catch (err) {
    logger.warn('Gemini Stage 7 reminder failed; using fallback', {
      invoiceNumber: invoice.invoice_number,
      message: err instanceof Error ? err.message : 'unknown error',
    });
    return fallback;
  }
}
