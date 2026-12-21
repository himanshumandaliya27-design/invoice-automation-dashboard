import { logger } from '../lib/logger.js';
import { supabaseAdmin } from '../lib/supabase.js';
import type { AuditLogEntry, InvoiceRow, StudioSettingsRow } from '../types.js';
import { downloadPdfFromDrive, extractDriveFileId } from '../services/driveService.js';
import { draftStage1Reminder, draftStage7Reminder } from '../services/geminiAgent.js';
import { sendGmailMessage } from '../services/gmailService.js';
import { getGoogleClientsForOwner } from '../services/googleClient.js';
import { convertHtmlToPdf } from '../services/gotenberg.js';
import { escapeHtml, renderInvoiceHtml } from '../services/invoiceHtml.js';
import {
  buildPdfFilename,
  computeDaysOverdue,
  formatCurrency,
  formatDisplayDate,
  getTodayIST,
} from '../services/invoiceMath.js';

export type DunningTier = 'none' | 'polite_1' | 'firm_7' | 'escalate_14';

/**
 * Pure tiering function for Loop 2 overdue dunning.
 * - daysOverdue >= 14 && reminderStage < 14 -> 'escalate_14'
 * - daysOverdue >= 7  && reminderStage < 7  -> 'firm_7'
 * - daysOverdue >= 1  && reminderStage < 1  -> 'polite_1'
 * - otherwise -> 'none'
 */
export function resolveDunningTier(
  daysOverdue: number,
  reminderStage: number
): DunningTier {
  if (!Number.isFinite(daysOverdue) || daysOverdue < 1) return 'none';
  const stage = Number.isFinite(reminderStage) ? reminderStage : 0;

  if (daysOverdue >= 14 && stage < 14) return 'escalate_14';
  if (daysOverdue >= 7 && stage < 7) return 'firm_7';
  if (daysOverdue >= 1 && stage < 1) return 'polite_1';
  return 'none';
}

export interface DunningJobSummary {
  processedOwners: number;
  stage1Sent: number;
  stage7Sent: number;
  stage14Escalated: number;
  skipped: number;
  errors: Array<{ ownerId: string; invoiceId?: string; message: string }>;
}

let isDunningRunning = false;

function buildEscalationEmailHtml(
  invoice: InvoiceRow,
  grandTotalFormatted: string,
  dueDateFormatted: string,
  daysOverdue: number
): string {
  const driveLink =
    invoice.pdf_drive_url && /^https?:\/\//i.test(invoice.pdf_drive_url)
      ? `<a href="${escapeHtml(invoice.pdf_drive_url)}" style="color: #18181b; font-weight: 600;">Open archived PDF in Google Drive</a>`
      : '<em>No archived Drive PDF URL on record</em>';

  return `
    <div style="font-family: 'Inter', Arial, sans-serif; color: #18181b; max-width: 600px; line-height: 1.55;">
      <div style="border-top: 4px solid #dc2626; padding-top: 14px;">
        <h2 style="margin: 0 0 8px 0; font-size: 18px;">Stage 14 Overdue Escalation — ${escapeHtml(invoice.invoice_number)}</h2>
        <p style="margin: 0 0 14px 0; color: #52525b; font-size: 13px;">
          This invoice is now <strong>${escapeHtml(daysOverdue)} days overdue</strong> after automated Stage 1 and Stage 7 reminders. Manual follow-up is recommended.
        </p>
        <table style="width: 100%; border-collapse: collapse; border: 1px solid #e4e4e7; font-size: 13px;">
          <tr><td style="padding: 8px 12px; color: #52525b; border-bottom: 1px solid #e4e4e7;">Client</td><td style="padding: 8px 12px; text-align: right; border-bottom: 1px solid #e4e4e7;"><strong>${escapeHtml(invoice.client_name)}</strong></td></tr>
          ${invoice.client_company ? `<tr><td style="padding: 8px 12px; color: #52525b; border-bottom: 1px solid #e4e4e7;">Company</td><td style="padding: 8px 12px; text-align: right; border-bottom: 1px solid #e4e4e7;">${escapeHtml(invoice.client_company)}</td></tr>` : ''}
          <tr><td style="padding: 8px 12px; color: #52525b; border-bottom: 1px solid #e4e4e7;">Email</td><td style="padding: 8px 12px; text-align: right; border-bottom: 1px solid #e4e4e7;">${escapeHtml(invoice.client_email)}</td></tr>
          ${invoice.client_phone ? `<tr><td style="padding: 8px 12px; color: #52525b; border-bottom: 1px solid #e4e4e7;">Phone</td><td style="padding: 8px 12px; text-align: right; border-bottom: 1px solid #e4e4e7;">${escapeHtml(invoice.client_phone)}</td></tr>` : ''}
          ${invoice.project_context ? `<tr><td style="padding: 8px 12px; color: #52525b; border-bottom: 1px solid #e4e4e7;">Project</td><td style="padding: 8px 12px; text-align: right; border-bottom: 1px solid #e4e4e7;">${escapeHtml(invoice.project_context)}</td></tr>` : ''}
          <tr><td style="padding: 8px 12px; color: #52525b; border-bottom: 1px solid #e4e4e7;">Amount Due</td><td style="padding: 8px 12px; text-align: right; font-weight: 700; border-bottom: 1px solid #e4e4e7;">${escapeHtml(grandTotalFormatted)}</td></tr>
          <tr><td style="padding: 8px 12px; color: #52525b; border-bottom: 1px solid #e4e4e7;">Due Date</td><td style="padding: 8px 12px; text-align: right; border-bottom: 1px solid #e4e4e7;">${escapeHtml(dueDateFormatted)}</td></tr>
          <tr><td style="padding: 8px 12px; color: #52525b;">Archived PDF</td><td style="padding: 8px 12px; text-align: right;">${driveLink}</td></tr>
        </table>
      </div>
    </div>
  `.trim();
}

/**
 * Runs the daily multi-tenant overdue dunning job with mutex lock and per-owner isolation.
 */
export async function runDunningJob(): Promise<DunningJobSummary> {
  if (isDunningRunning) {
    logger.warn('Skipping overlapping dunning job execution');
    return {
      processedOwners: 0,
      stage1Sent: 0,
      stage7Sent: 0,
      stage14Escalated: 0,
      skipped: 0,
      errors: [{ ownerId: 'system', message: 'Dunning job already running.' }],
    };
  }

  isDunningRunning = true;
  const summary: DunningJobSummary = {
    processedOwners: 0,
    stage1Sent: 0,
    stage7Sent: 0,
    stage14Escalated: 0,
    skipped: 0,
    errors: [],
  };

  try {
    const todayIST = getTodayIST();
    const { data: overdueRows, error: queryErr } = await supabaseAdmin
      .from('invoices')
      .select('*')
      .in('status', ['Sent', 'Overdue'])
      .lt('due_date', todayIST)
      .lt('reminder_stage', 14)
      .order('due_date', { ascending: true });

    if (queryErr) {
      throw new Error(`Dunning invoice query failed: ${queryErr.message}`);
    }

    const grouped = new Map<string, InvoiceRow[]>();
    for (const row of (overdueRows ?? []) as InvoiceRow[]) {
      if (!row.owner_id) {
        summary.skipped += 1;
        continue;
      }
      const list = grouped.get(row.owner_id) ?? [];
      list.push(row);
      grouped.set(row.owner_id, list);
    }

    for (const [ownerId, invoices] of grouped.entries()) {
      try {
        const { data: settingsRow, error: settingsErr } = await supabaseAdmin
          .from('studio_settings')
          .select('*')
          .eq('owner_id', ownerId)
          .maybeSingle();

        if (settingsErr || !settingsRow) {
          summary.skipped += invoices.length;
          logger.warn('Skipping dunning for owner without studio_settings', { ownerId });
          continue;
        }

        const settings = settingsRow as StudioSettingsRow;
        if (settings.dunning_enabled === false) {
          summary.skipped += invoices.length;
          continue;
        }

        let googleClients: Awaited<ReturnType<typeof getGoogleClientsForOwner>>;
        try {
          googleClients = await getGoogleClientsForOwner(ownerId);
        } catch (err) {
          summary.skipped += invoices.length;
          logger.warn('Skipping dunning for owner with disconnected Google account', {
            ownerId,
            message: err instanceof Error ? err.message : 'not connected',
          });
          continue;
        }

        summary.processedOwners += 1;

        for (const invoice of invoices) {
          try {
            const daysOverdue = computeDaysOverdue(invoice.due_date, todayIST);
            const tier = resolveDunningTier(daysOverdue, Number(invoice.reminder_stage ?? 0));
            if (tier === 'none') {
              summary.skipped += 1;
              continue;
            }

            const currency = (invoice.currency || settings.default_currency || 'INR').toUpperCase();
            const grandTotalFormatted = formatCurrency(Number(invoice.grand_total), currency);
            const dueDateFormatted = formatDisplayDate(invoice.due_date, currency);
            const existingAudit = Array.isArray(invoice.audit_log) ? invoice.audit_log : [];

            if (tier === 'polite_1') {
              const draft = await draftStage1Reminder(invoice, settings, daysOverdue);
              const sent = await sendGmailMessage({
                gmail: googleClients.gmail,
                ownerId,
                fromEmail: googleClients.googleEmail,
                fromName: settings.display_name || undefined,
                toEmail: invoice.client_email,
                subject: draft.email_subject,
                htmlBody: draft.email_html_body,
              });

              const auditEntry: AuditLogEntry = {
                event: 'dunning_stage_1_sent',
                timestamp: new Date().toISOString(),
                days_overdue: daysOverdue,
                gmail_message_id: sent.gmailMessageId,
              };

              await supabaseAdmin
                .from('invoices')
                .update({
                  status: 'Overdue',
                  reminder_stage: 1,
                  audit_log: [...existingAudit, auditEntry],
                  updated_at: new Date().toISOString(),
                })
                .eq('invoice_id', invoice.invoice_id)
                .eq('owner_id', ownerId)
                .lt('reminder_stage', 1);

              summary.stage1Sent += 1;
            } else if (tier === 'firm_7') {
              const driveFileId = extractDriveFileId(invoice.pdf_drive_url);
              const [draft, drivePdf] = await Promise.all([
                draftStage7Reminder(invoice, settings, daysOverdue),
                driveFileId
                  ? downloadPdfFromDrive(googleClients.drive, driveFileId).catch(() => null)
                  : Promise.resolve(null),
              ]);

              // Fallback: re-render PDF via Gotenberg if Drive file ID is missing or 404
              let pdfBuffer = drivePdf;
              if (!pdfBuffer) {
                const html = renderInvoiceHtml(invoice, settings);
                pdfBuffer = await convertHtmlToPdf(html);
              }

              const filename = buildPdfFilename(
                invoice.invoice_number,
                invoice.client_company || invoice.client_name
              );

              const sent = await sendGmailMessage({
                gmail: googleClients.gmail,
                ownerId,
                fromEmail: googleClients.googleEmail,
                fromName: settings.display_name || undefined,
                toEmail: invoice.client_email,
                subject: draft.email_subject,
                htmlBody: draft.email_html_body,
                attachment: {
                  filename,
                  mimeType: 'application/pdf',
                  content: pdfBuffer,
                },
              });

              const auditEntry: AuditLogEntry = {
                event: 'dunning_stage_7_sent',
                timestamp: new Date().toISOString(),
                days_overdue: daysOverdue,
                gmail_message_id: sent.gmailMessageId,
                pdf_source: drivePdf ? 'drive' : 'gotenberg_fallback',
              };

              await supabaseAdmin
                .from('invoices')
                .update({
                  status: 'Overdue',
                  reminder_stage: 7,
                  audit_log: [...existingAudit, auditEntry],
                  updated_at: new Date().toISOString(),
                })
                .eq('invoice_id', invoice.invoice_id)
                .eq('owner_id', ownerId)
                .lt('reminder_stage', 7);

              summary.stage7Sent += 1;
            } else if (tier === 'escalate_14') {
              const ownerAlertEmail = settings.email || googleClients.googleEmail;
              if (!ownerAlertEmail) {
                summary.skipped += 1;
                continue;
              }

              const sent = await sendGmailMessage({
                gmail: googleClients.gmail,
                ownerId,
                fromEmail: googleClients.googleEmail,
                fromName: settings.display_name || 'CUT/ROOM Billing',
                toEmail: ownerAlertEmail,
                subject: `[Overdue 14d+] Escalation: ${invoice.invoice_number} — ${grandTotalFormatted}`,
                htmlBody: buildEscalationEmailHtml(
                  invoice,
                  grandTotalFormatted,
                  dueDateFormatted,
                  daysOverdue
                ),
              });

              const auditEntry: AuditLogEntry = {
                event: 'dunning_stage_14_escalated',
                timestamp: new Date().toISOString(),
                days_overdue: daysOverdue,
                gmail_message_id: sent.gmailMessageId,
                escalated_to: ownerAlertEmail,
              };

              await supabaseAdmin
                .from('invoices')
                .update({
                  status: 'Overdue',
                  reminder_stage: 14,
                  audit_log: [...existingAudit, auditEntry],
                  updated_at: new Date().toISOString(),
                })
                .eq('invoice_id', invoice.invoice_id)
                .eq('owner_id', ownerId)
                .lt('reminder_stage', 14);

              summary.stage14Escalated += 1;
            }
          } catch (invErr) {
            const msg = invErr instanceof Error ? invErr.message : 'Unknown invoice dunning error';
            summary.errors.push({
              ownerId,
              invoiceId: invoice.invoice_id,
              message: msg,
            });
            logger.error('Dunning error for single invoice', {
              ownerId,
              invoiceId: invoice.invoice_id,
              message: msg,
            });
          }
        }
      } catch (ownerErr) {
        const msg = ownerErr instanceof Error ? ownerErr.message : 'Unknown owner dunning error';
        summary.errors.push({ ownerId, message: msg });
        logger.error('Dunning error for owner batch', { ownerId, message: msg });
      }
    }

    logger.info('Completed daily dunning job', { ...summary });
    return summary;
  } finally {
    isDunningRunning = false;
  }
}
