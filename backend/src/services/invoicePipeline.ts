import crypto from 'node:crypto';
import { z } from 'zod';
import { env } from '../config/env.js';
import { signApprovalAction } from '../lib/crypto.js';
import { logger } from '../lib/logger.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { HttpError } from '../middleware/errorHandler.js';
import type { AuditLogEntry, InvoiceRow, InvoiceStyle, StudioSettingsRow } from '../types.js';
import { uploadPdfToDrive } from './driveService.js';
import { auditInvoiceAnomaly, draftClientEmail } from './geminiAgent.js';
import { sendGmailMessage } from './gmailService.js';
import { getGoogleClientsForOwner, hasActiveGoogleConnection } from './googleClient.js';
import { convertHtmlToPdf } from './gotenberg.js';
import { escapeHtml, renderInvoiceHtml } from './invoiceHtml.js';
import {
  buildPdfFilename,
  computeDedupeHash,
  computeDueDate,
  computeInvoiceMath,
  formatCurrency,
  formatDisplayDate,
  getDefaultApprovalThreshold,
  getTodayIST,
} from './invoiceMath.js';
import {
  allocateNextInvoiceNumber,
  ensureStudioSettings,
  findProcessedDuplicate,
} from './invoiceSequence.js';

export const createInvoiceSchema = z.object({
  invoice_id: z.string().uuid().optional(),
  idempotency_key: z.string().trim().min(1).max(200),
  client: z.object({
    client_id: z.string().trim().min(1).max(120),
    name: z.string().trim().max(200).optional(),
    email: z.string().trim().email(),
    company: z.string().trim().max(200).optional(),
    phone: z.string().trim().max(80).optional(),
    address: z.string().trim().max(600).optional(),
  }),
  invoice_meta: z
    .object({
      currency: z.string().trim().min(3).max(3).optional(),
      tax_rate: z.coerce.number().min(0).max(100).optional(),
      discount: z.coerce.number().min(0).optional(),
      due_days: z.coerce.number().int().min(0).max(365).optional(),
      turnaround_days: z.coerce.number().int().min(0).max(365).optional(),
      project_context: z.string().trim().max(1000).optional(),
      document_type: z.string().trim().max(80).optional(),
      issue_date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'issue_date must be YYYY-MM-DD')
        .optional(),
      style: z.record(z.unknown()).optional(),
    })
    .optional()
    .default({}),
  line_items: z
    .array(
      z.object({
        description: z.string().trim().min(1).max(500),
        quantity: z.coerce.number().positive(),
        unit_price: z.coerce.number().min(0),
      })
    )
    .min(1, 'At least one line item is required'),
});

export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;

function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  return (err as { code?: string }).code === '23505';
}

function buildOwnerApprovalEmailHtml(input: {
  invoice: InvoiceRow;
  grandTotalFormatted: string;
  dueDateFormatted: string;
  riskLevel: string;
  reason: string;
  approveUrl: string;
  rejectUrl: string;
}): string {
  const { invoice } = input;
  const currency = (invoice.currency || 'INR').toUpperCase();
  const itemsHtml = invoice.line_items
    .map(
      (item) => `
        <tr>
          <td style="padding: 8px 10px; border-bottom: 1px solid #e4e4e7;">${escapeHtml(item.description)}</td>
          <td style="padding: 8px 10px; border-bottom: 1px solid #e4e4e7; text-align: right;">${escapeHtml(item.quantity)}</td>
          <td style="padding: 8px 10px; border-bottom: 1px solid #e4e4e7; text-align: right;">${escapeHtml(formatCurrency(Number(item.unit_price), currency))}</td>
        </tr>
      `
    )
    .join('');

  return `
    <div style="font-family: 'Inter', Arial, sans-serif; color: #18181b; max-width: 620px; line-height: 1.55;">
      <div style="border-top: 4px solid #d97706; padding-top: 14px;">
        <h2 style="margin: 0 0 6px 0; font-size: 18px;">Approval Required — ${escapeHtml(invoice.invoice_number)}</h2>
        <p style="margin: 0 0 14px 0; color: #52525b; font-size: 13px;">
          This invoice was held before sending to your client. Risk level: <strong>${escapeHtml(input.riskLevel.toUpperCase())}</strong>.
        </p>
        <div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 6px; padding: 10px 12px; margin-bottom: 16px; font-size: 13px;">
          <strong>Review Note:</strong> ${escapeHtml(input.reason)}
        </div>
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 13px;">
          <tr><td style="padding: 4px 0; color: #52525b;">Client</td><td style="text-align: right;"><strong>${escapeHtml(invoice.client_name)}</strong> (${escapeHtml(invoice.client_email)})</td></tr>
          ${invoice.client_company ? `<tr><td style="padding: 4px 0; color: #52525b;">Company</td><td style="text-align: right;">${escapeHtml(invoice.client_company)}</td></tr>` : ''}
          ${invoice.project_context ? `<tr><td style="padding: 4px 0; color: #52525b;">Project</td><td style="text-align: right;">${escapeHtml(invoice.project_context)}</td></tr>` : ''}
          <tr><td style="padding: 4px 0; color: #52525b;">Grand Total</td><td style="text-align: right; font-size: 15px;"><strong>${escapeHtml(input.grandTotalFormatted)}</strong></td></tr>
          <tr><td style="padding: 4px 0; color: #52525b;">Due Date</td><td style="text-align: right;">${escapeHtml(input.dueDateFormatted)}</td></tr>
        </table>
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 18px; font-size: 12.5px; border: 1px solid #e4e4e7;">
          <thead>
            <tr style="background: #f4f4f5;">
              <th style="text-align: left; padding: 8px 10px;">Description</th>
              <th style="text-align: right; padding: 8px 10px;">Qty</th>
              <th style="text-align: right; padding: 8px 10px;">Unit Price</th>
            </tr>
          </thead>
          <tbody>${itemsHtml}</tbody>
        </table>
        <div style="margin-top: 20px;">
          <a href="${escapeHtml(input.approveUrl)}" style="display: inline-block; padding: 11px 18px; background: #18181b; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: 600; margin-right: 10px;">Review &amp; Approve</a>
          <a href="${escapeHtml(input.rejectUrl)}" style="display: inline-block; padding: 11px 18px; background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; text-decoration: none; border-radius: 6px; font-weight: 600;">Review &amp; Reject</a>
        </div>
        <p style="margin-top: 14px; font-size: 11.5px; color: #71717a;">
          Links expire in 72 hours. For security, clicking opens a confirmation button before any action is executed.
        </p>
      </div>
    </div>
  `.trim();
}

/**
 * Generates HTML/PDF + drafts client email in parallel, then sends via Gmail & archives to Drive.
 * Uses an atomic status claim so duplicate clicks or concurrent requests cannot double-send.
 */
export async function deliverInvoice(
  invoice: InvoiceRow,
  settings: StudioSettingsRow
): Promise<{
  status: 'Sent';
  invoice_id: string;
  invoice_number: string;
  pdf_drive_url: string | null;
  grand_total: number;
  grand_total_formatted: string;
  gmail_message_id: string;
  drive_warning?: string;
}> {
  const ownerId = invoice.owner_id;
  if (!ownerId) {
    throw new HttpError(400, 'MISSING_OWNER', 'Invoice is missing owner_id.');
  }

  // Atomic state lock: only transition from Draft / Pending Approval -> Sending
  const { data: claimed, error: claimErr } = await supabaseAdmin
    .from('invoices')
    .update({
      status: 'Sending',
      updated_at: new Date().toISOString(),
    })
    .eq('invoice_id', invoice.invoice_id)
    .eq('owner_id', ownerId)
    .in('status', ['Draft', 'Pending Approval'])
    .select('*')
    .maybeSingle();

  if (claimErr) {
    throw new Error(`Failed to lock invoice for delivery: ${claimErr.message}`);
  }
  if (!claimed) {
    throw new HttpError(
      409,
      'INVOICE_ALREADY_PROCESSING',
      `Invoice ${invoice.invoice_number} is already sent, rejected, or currently being delivered.`
    );
  }

  const activeInvoice = claimed as InvoiceRow;
  const currency = (activeInvoice.currency || 'INR').toUpperCase();
  const grandTotalFormatted = formatCurrency(Number(activeInvoice.grand_total), currency);

  try {
    const googleClients = await getGoogleClientsForOwner(ownerId);
    const html = renderInvoiceHtml(activeInvoice, settings);

    // Run PDF generation & Gemini email drafting in parallel
    const [pdfBuffer, emailDraft] = await Promise.all([
      convertHtmlToPdf(html),
      draftClientEmail(activeInvoice, settings),
    ]);

    const filename = buildPdfFilename(
      activeInvoice.invoice_number,
      activeInvoice.client_company || activeInvoice.client_name
    );

    // Run Gmail send & Drive upload in parallel without losing Gmail message ID if Drive fails
    const [gmailResult, driveResult] = await Promise.allSettled([
      sendGmailMessage({
        gmail: googleClients.gmail,
        ownerId,
        fromEmail: googleClients.googleEmail,
        fromName: settings.display_name || undefined,
        toEmail: activeInvoice.client_email,
        subject: emailDraft.email_subject,
        htmlBody: emailDraft.email_html_body,
        attachment: {
          filename,
          mimeType: 'application/pdf',
          content: pdfBuffer,
        },
      }),
      uploadPdfToDrive({
        drive: googleClients.drive,
        ownerId,
        folderId: googleClients.gdriveFolderId,
        filename,
        pdfBuffer,
      }),
    ]);

    if (gmailResult.status === 'rejected') {
      // Revert back to Pending Approval so owner can safely retry
      await supabaseAdmin
        .from('invoices')
        .update({
          status: 'Pending Approval',
          updated_at: new Date().toISOString(),
        })
        .eq('invoice_id', activeInvoice.invoice_id)
        .eq('owner_id', ownerId);
      throw gmailResult.reason;
    }

    const gmailMessageId = gmailResult.value.gmailMessageId;
    let pdfDriveUrl: string | null = activeInvoice.pdf_drive_url ?? null;
    let driveWarning: string | undefined;

    if (driveResult.status === 'fulfilled') {
      pdfDriveUrl = driveResult.value.webViewLink;
    } else {
      driveWarning =
        driveResult.reason instanceof Error
          ? driveResult.reason.message
          : 'Google Drive upload failed; email was already delivered.';
      logger.warn('Gmail succeeded but Google Drive upload failed', {
        ownerId,
        invoiceId: activeInvoice.invoice_id,
        gmailMessageId,
        driveWarning,
      });
    }

    const existingAudit = Array.isArray(activeInvoice.audit_log) ? activeInvoice.audit_log : [];
    const newAuditEntry: AuditLogEntry = {
      event: 'invoice_sent',
      timestamp: new Date().toISOString(),
      gmail_message_id: gmailMessageId,
      pdf_drive_url: pdfDriveUrl,
      ...(driveWarning ? { drive_warning: driveWarning } : {}),
    };

    const { error: updateErr } = await supabaseAdmin
      .from('invoices')
      .update({
        status: 'Sent',
        pdf_drive_url: pdfDriveUrl,
        gmail_message_id: gmailMessageId,
        reminder_stage: 0,
        audit_log: [...existingAudit, newAuditEntry],
        updated_at: new Date().toISOString(),
      })
      .eq('invoice_id', activeInvoice.invoice_id)
      .eq('owner_id', ownerId);

    if (updateErr) {
      logger.error('Invoice email sent but final DB status update failed', {
        ownerId,
        invoiceId: activeInvoice.invoice_id,
        gmailMessageId,
        message: updateErr.message,
      });
      throw new Error(`Invoice sent but failed to persist final status: ${updateErr.message}`);
    }

    return {
      status: 'Sent',
      invoice_id: activeInvoice.invoice_id,
      invoice_number: activeInvoice.invoice_number,
      pdf_drive_url: pdfDriveUrl,
      grand_total: Number(activeInvoice.grand_total),
      grand_total_formatted: grandTotalFormatted,
      gmail_message_id: gmailMessageId,
      ...(driveWarning ? { drive_warning: driveWarning } : {}),
    };
  } catch (err) {
    // Only revert if we haven't already transitioned out of Sending
    await supabaseAdmin
      .from('invoices')
      .update({
        status: 'Pending Approval',
        updated_at: new Date().toISOString(),
      })
      .eq('invoice_id', activeInvoice.invoice_id)
      .eq('owner_id', ownerId)
      .eq('status', 'Sending');
    throw err;
  }
}

/**
 * Full Loop 1 orchestration for POST /api/v1/invoices/create.
 */
export async function runInvoiceCreationPipeline(
  ownerId: string,
  ownerAuthEmail: string | undefined,
  payload: CreateInvoiceInput
) {
  // 1. Load owner settings & verify active Google integration BEFORE burning a sequence number
  const settings = await ensureStudioSettings(ownerId, ownerAuthEmail ?? '');
  const googleActive = await hasActiveGoogleConnection(ownerId);
  if (!googleActive) {
    throw new HttpError(
      409,
      'GOOGLE_NOT_CONNECTED',
      'Google Gmail & Drive not connected. Connect your account in Settings before sending invoices.'
    );
  }

  // If promoting an existing Draft row, verify ownership & status first
  let existingDraft: InvoiceRow | null = null;
  if (payload.invoice_id) {
    const { data: draftRow, error: draftErr } = await supabaseAdmin
      .from('invoices')
      .select('*')
      .eq('invoice_id', payload.invoice_id)
      .eq('owner_id', ownerId)
      .maybeSingle();

    if (draftErr) {
      throw new Error(`Failed to load draft invoice: ${draftErr.message}`);
    }
    if (!draftRow) {
      throw new HttpError(404, 'DRAFT_NOT_FOUND', 'Draft invoice not found for this account.');
    }
    if (draftRow.status !== 'Draft') {
      return {
        httpStatus: 200 as const,
        body: {
          status: 'duplicate' as const,
          invoice_id: draftRow.invoice_id,
          invoice_number: draftRow.invoice_number,
          pdf_drive_url: draftRow.pdf_drive_url,
        },
      };
    }
    existingDraft = draftRow as InvoiceRow;
  }

  // 2. Per-owner idempotency check
  const duplicate = await findProcessedDuplicate(
    ownerId,
    payload.idempotency_key,
    existingDraft?.invoice_id
  );
  if (duplicate) {
    return {
      httpStatus: 200 as const,
      body: {
        status: 'duplicate' as const,
        invoice_id: duplicate.invoice_id,
        invoice_number: duplicate.invoice_number,
        pdf_drive_url: duplicate.pdf_drive_url,
      },
    };
  }

  // 3. Deterministic math & normalization (ZERO LLM arithmetic)
  const currency = (
    payload.invoice_meta.currency ||
    settings.default_currency ||
    'INR'
  )
    .trim()
    .toUpperCase();
  const issueDate = payload.invoice_meta.issue_date || getTodayIST();
  const dueDays = payload.invoice_meta.due_days ?? 7;
  const dueDate = computeDueDate(issueDate, dueDays);
  const turnaroundDays = payload.invoice_meta.turnaround_days ?? 0;
  const docType =
    payload.invoice_meta.document_type ||
    settings.default_document_type ||
    'Proforma Invoice';

  const math = computeInvoiceMath({
    lineItems: payload.line_items,
    currency,
    discount: payload.invoice_meta.discount,
    taxRate: payload.invoice_meta.tax_rate,
  });

  const clientName = (payload.client.name || payload.client.company || payload.client.email).trim();
  const clientEmail = payload.client.email.trim().toLowerCase();
  const clientCompany = payload.client.company?.trim() || null;
  const clientPhone = payload.client.phone?.trim() || '';
  const clientAddress = payload.client.address?.trim() || '';
  const projectContext = payload.invoice_meta.project_context?.trim() || null;
  const dedupeHash = computeDedupeHash(ownerId, clientEmail, math.grandTotal, issueDate);

  const invoiceStyle = (payload.invoice_meta.style ?? settings.invoice_style ?? {}) as InvoiceStyle;

  // Retry loop up to 3 attempts to handle concurrent 23505 sequence race conditions
  let persistedInvoice: InvoiceRow | null = null;
  let lastAnomaly: Awaited<ReturnType<typeof auditInvoiceAnomaly>> | null = null;

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const seq = await allocateNextInvoiceNumber(
      ownerId,
      issueDate,
      settings,
      existingDraft?.invoice_id
    );

    if (!lastAnomaly) {
      lastAnomaly = await auditInvoiceAnomaly({
        invoiceNumber: seq.invoiceNumber,
        currency,
        clientName,
        clientCompany,
        clientEmail,
        projectContext,
        lineItems: math.lineItems,
        subtotal: math.subtotal,
        discount: math.discount,
        discountPct: math.discountPct,
        taxRate: math.taxRate,
        taxAmount: math.taxAmount,
        grandTotal: math.grandTotal,
        grandTotalFormatted: math.grandTotalFormatted,
        issueDate,
        dueDate,
      });
    }

    const threshold =
      typeof settings.approval_threshold === 'number' && Number.isFinite(settings.approval_threshold)
        ? settings.approval_threshold
        : getDefaultApprovalThreshold(currency);

    const requiresApproval =
      math.grandTotal > threshold || lastAnomaly.anomaly_detected === true;

    const initialStatus = requiresApproval ? 'Pending Approval' : 'Draft';
    const baseAudit = Array.isArray(existingDraft?.audit_log) ? existingDraft.audit_log : [];
    const auditEntry: AuditLogEntry = requiresApproval
      ? {
          event: 'pending_owner_approval',
          timestamp: new Date().toISOString(),
          risk_level: lastAnomaly.risk_level,
          reason: lastAnomaly.reason,
        }
      : {
          event: 'created_auto_approved',
          timestamp: new Date().toISOString(),
          risk_level: lastAnomaly.risk_level,
        };

    const rowPayload = {
      invoice_number: seq.invoiceNumber,
      idempotency_key: payload.idempotency_key,
      dedupe_hash: dedupeHash,
      client_id: payload.client.client_id,
      client_name: clientName,
      client_email: clientEmail,
      client_company: clientCompany,
      client_phone: clientPhone,
      client_address: clientAddress,
      project_context: projectContext,
      line_items: math.lineItems,
      currency,
      subtotal: math.subtotal,
      discount: math.discount,
      tax_rate: math.taxRate,
      tax_amount: math.taxAmount,
      grand_total: math.grandTotal,
      issue_date: issueDate,
      due_date: dueDate,
      due_days: dueDays,
      turnaround_days: turnaroundDays,
      status: initialStatus,
      reminder_stage: 0,
      audit_log: [...baseAudit, auditEntry],
      owner_id: ownerId,
      style: invoiceStyle,
      document_type: docType,
      financial_year: seq.financialYear,
      sequence_number: seq.sequenceNumber,
      payment_communication: seq.paymentCommunication,
      amount_in_words: math.amountInWords,
      updated_at: new Date().toISOString(),
    };

    if (existingDraft) {
      const { data, error } = await supabaseAdmin
        .from('invoices')
        .update(rowPayload)
        .eq('invoice_id', existingDraft.invoice_id)
        .eq('owner_id', ownerId)
        .select('*')
        .single();

      if (!error && data) {
        persistedInvoice = data as InvoiceRow;
        break;
      }
      if (isUniqueViolation(error) && attempt < 3) {
        continue;
      }
      throw new Error(`Failed to promote draft invoice: ${error?.message ?? 'unknown'}`);
    } else {
      const { data, error } = await supabaseAdmin
        .from('invoices')
        .insert({
          invoice_id: crypto.randomUUID(),
          ...rowPayload,
        })
        .select('*')
        .single();

      if (!error && data) {
        persistedInvoice = data as InvoiceRow;
        break;
      }
      if (isUniqueViolation(error) && attempt < 3) {
        // Re-check idempotency in case another request raced with the same key
        const raceDup = await findProcessedDuplicate(ownerId, payload.idempotency_key);
        if (raceDup) {
          return {
            httpStatus: 200 as const,
            body: {
              status: 'duplicate' as const,
              invoice_id: raceDup.invoice_id,
              invoice_number: raceDup.invoice_number,
              pdf_drive_url: raceDup.pdf_drive_url,
            },
          };
        }
        continue;
      }
      throw new Error(`Failed to insert invoice: ${error?.message ?? 'unknown'}`);
    }
  }

  if (!persistedInvoice || !lastAnomaly) {
    throw new HttpError(409, 'SEQUENCE_CONTENTION', 'Could not allocate a unique invoice number. Please retry.');
  }

  // 5. Approval gate (NO in-memory pauses)
  if (persistedInvoice.status === 'Pending Approval') {
    const ownerAlertEmail = settings.email || ownerAuthEmail;
    if (ownerAlertEmail) {
      try {
        const googleClients = await getGoogleClientsForOwner(ownerId);
        const approveSig = signApprovalAction(
          persistedInvoice.invoice_id,
          'approve',
          env.APPROVAL_HMAC_SECRET
        );
        const rejectSig = signApprovalAction(
          persistedInvoice.invoice_id,
          'reject',
          env.APPROVAL_HMAC_SECRET
        );
        const approveUrl = `${env.BACKEND_URL}/api/v1/invoices/${persistedInvoice.invoice_id}/approval?action=approve&exp=${approveSig.exp}&sig=${encodeURIComponent(approveSig.sig)}`;
        const rejectUrl = `${env.BACKEND_URL}/api/v1/invoices/${persistedInvoice.invoice_id}/approval?action=reject&exp=${rejectSig.exp}&sig=${encodeURIComponent(rejectSig.sig)}`;

        await sendGmailMessage({
          gmail: googleClients.gmail,
          ownerId,
          fromEmail: googleClients.googleEmail,
          fromName: settings.display_name || 'CUT/ROOM Billing',
          toEmail: ownerAlertEmail,
          subject: `[Approval Required] ${persistedInvoice.invoice_number} — ${math.grandTotalFormatted}`,
          htmlBody: buildOwnerApprovalEmailHtml({
            invoice: persistedInvoice,
            grandTotalFormatted: math.grandTotalFormatted,
            dueDateFormatted: formatDisplayDate(dueDate, currency),
            riskLevel: lastAnomaly.risk_level,
            reason: lastAnomaly.reason,
            approveUrl,
            rejectUrl,
          }),
        });
      } catch (err) {
        logger.warn('Failed to send owner approval email (invoice remains Pending Approval)', {
          ownerId,
          invoiceId: persistedInvoice.invoice_id,
          message: err instanceof Error ? err.message : 'unknown error',
        });
      }
    }

    return {
      httpStatus: 202 as const,
      body: {
        status: 'Pending Approval' as const,
        invoice_id: persistedInvoice.invoice_id,
        invoice_number: persistedInvoice.invoice_number,
        grand_total: math.grandTotal,
        grand_total_formatted: math.grandTotalFormatted,
        risk_level: lastAnomaly.risk_level,
        reason: lastAnomaly.reason,
      },
    };
  }

  // 6. Auto-approved -> deliver immediately
  const delivered = await deliverInvoice(persistedInvoice, settings);
  return {
    httpStatus: 200 as const,
    body: delivered,
  };
}

/**
 * Rejects a Pending Approval invoice and records the audit entry.
 */
export async function rejectInvoice(
  invoice: InvoiceRow,
  source: 'dashboard' | 'email'
): Promise<{ status: 'Rejected'; invoice_id: string; invoice_number: string }> {
  const existingAudit = Array.isArray(invoice.audit_log) ? invoice.audit_log : [];
  const { data, error } = await supabaseAdmin
    .from('invoices')
    .update({
      status: 'Rejected',
      audit_log: [
        ...existingAudit,
        {
          event: 'rejected_by_owner',
          timestamp: new Date().toISOString(),
          source,
        },
      ],
      updated_at: new Date().toISOString(),
    })
    .eq('invoice_id', invoice.invoice_id)
    .eq('owner_id', invoice.owner_id)
    .in('status', ['Pending Approval', 'Draft'])
    .select('invoice_id, invoice_number')
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to reject invoice: ${error.message}`);
  }
  if (!data) {
    throw new HttpError(
      409,
      'INVALID_STATE',
      `Invoice ${invoice.invoice_number} cannot be rejected from status "${invoice.status}".`
    );
  }

  return {
    status: 'Rejected',
    invoice_id: data.invoice_id,
    invoice_number: data.invoice_number,
  };
}
