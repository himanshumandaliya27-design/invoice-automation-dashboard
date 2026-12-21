import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { type ApprovalAction, verifyApprovalAction } from '../lib/crypto.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { HttpError } from '../middleware/errorHandler.js';
import { verifySupabaseJwt } from '../middleware/verifySupabaseJwt.js';
import type { InvoiceRow, InvoiceStyle } from '../types.js';
import { convertHtmlToPdf } from '../services/gotenberg.js';
import { escapeHtml, renderInvoiceHtml } from '../services/invoiceHtml.js';
import {
  computeDueDate,
  computeInvoiceMath,
  formatCurrency,
  getTodayIST,
} from '../services/invoiceMath.js';
import {
  createInvoiceSchema,
  deliverInvoice,
  rejectInvoice,
  runInvoiceCreationPipeline,
} from '../services/invoicePipeline.js';
import { ensureStudioSettings } from '../services/invoiceSequence.js';

export const invoicesRouter = Router();

const uuidParamSchema = z.string().uuid();

const previewSchema = z.object({
  invoice_number: z.string().trim().max(80).default('INV/26-27/PREVIEW'),
  document_type: z.string().trim().max(80).optional(),
  issue_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  due_days: z.coerce.number().int().min(0).max(365).default(7),
  currency: z.string().trim().length(3).default('INR'),
  tax_rate: z.coerce.number().min(0).max(100).default(0),
  discount: z.coerce.number().min(0).default(0),
  project_context: z.string().trim().max(1000).optional(),
  client: z.object({
    name: z.string().trim().min(1).max(200),
    email: z.string().trim().max(200).default('client@example.com'),
    company: z.string().trim().max(200).optional(),
    phone: z.string().trim().max(80).optional(),
    address: z.string().trim().max(600).optional(),
  }),
  line_items: z
    .array(
      z.object({
        description: z.string().trim().min(1).max(500),
        quantity: z.coerce.number().positive(),
        unit_price: z.coerce.number().min(0),
      })
    )
    .min(1),
  style: z.record(z.unknown()).optional(),
});

function renderApprovalPage(input: {
  title: string;
  heading: string;
  message: string;
  form?: {
    actionUrl: string;
    invoiceId: string;
    action: ApprovalAction;
    exp: string;
    sig: string;
    buttonLabel: string;
    buttonBg: string;
  };
}): string {
  const formHtml = input.form
    ? `
      <form method="POST" action="${escapeHtml(input.form.actionUrl)}" style="margin-top: 22px;">
        <input type="hidden" name="action" value="${escapeHtml(input.form.action)}" />
        <input type="hidden" name="exp" value="${escapeHtml(input.form.exp)}" />
        <input type="hidden" name="sig" value="${escapeHtml(input.form.sig)}" />
        <button
          type="submit"
          style="width: 100%; padding: 13px 18px; border: 0; border-radius: 8px; background: ${escapeHtml(input.form.buttonBg)}; color: #ffffff; font-size: 15px; font-weight: 600; cursor: pointer;"
        >
          ${escapeHtml(input.form.buttonLabel)}
        </button>
      </form>
    `
    : `<a href="${escapeHtml(env.FRONTEND_URL)}" style="display:inline-block;margin-top:18px;color:#18181b;font-weight:600;text-decoration:none;">← Return to CUT/ROOM Dashboard</a>`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(input.title)}</title>
</head>
<body style="margin:0;padding:32px 16px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#18181b;">
  <div style="max-width:460px;margin:48px auto;background:#ffffff;border:1px solid #e4e4e7;border-radius:12px;padding:28px;box-shadow:0 4px 16px rgba(0,0,0,0.06);">
    <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#71717a;margin-bottom:8px;">CUT/ROOM Approval Gate</div>
    <h1 style="margin:0 0 10px 0;font-size:20px;">${escapeHtml(input.heading)}</h1>
    <p style="margin:0;font-size:14px;line-height:1.55;color:#3f3f46;">${escapeHtml(input.message)}</p>
    ${formHtml}
  </div>
</body>
</html>`;
}

/**
 * POST /api/v1/invoices/create
 */
invoicesRouter.post('/create', verifySupabaseJwt, async (req, res) => {
  const ownerId = req.user!.id;
  const payload = createInvoiceSchema.parse(req.body);
  const result = await runInvoiceCreationPipeline(ownerId, req.user?.email, payload);
  res.status(result.httpStatus).json(result.body);
});

/**
 * GET /api/v1/invoices/:id/approval
 * Scanner-safe confirmation screen. NEVER mutates database state on GET!
 */
invoicesRouter.get('/:id/approval', async (req, res) => {
  const invoiceIdParsed = uuidParamSchema.safeParse(req.params.id);
  const actionRaw = typeof req.query.action === 'string' ? req.query.action : '';
  const expRaw = typeof req.query.exp === 'string' ? req.query.exp : '';
  const sigRaw = typeof req.query.sig === 'string' ? req.query.sig : '';

  if (
    !invoiceIdParsed.success ||
    (actionRaw !== 'approve' && actionRaw !== 'reject') ||
    !expRaw ||
    !sigRaw
  ) {
    res
      .status(400)
      .type('html')
      .send(
        renderApprovalPage({
          title: 'Invalid Approval Link',
          heading: 'Invalid approval link',
          message: 'This approval link is missing required parameters or is malformed.',
        })
      );
    return;
  }

  const invoiceId = invoiceIdParsed.data;
  const exp = Number(expRaw);
  const isValid = verifyApprovalAction(
    invoiceId,
    actionRaw,
    exp,
    sigRaw,
    env.APPROVAL_HMAC_SECRET
  );

  if (!isValid) {
    res
      .status(403)
      .type('html')
      .send(
        renderApprovalPage({
          title: 'Link Expired or Invalid',
          heading: 'Approval link expired or invalid',
          message: 'Please open your CUT/ROOM dashboard to review and approve or reject this invoice.',
        })
      );
    return;
  }

  const { data: invoice } = await supabaseAdmin
    .from('invoices')
    .select('invoice_id, invoice_number, client_name, grand_total, currency, status')
    .eq('invoice_id', invoiceId)
    .maybeSingle();

  if (!invoice) {
    res
      .status(404)
      .type('html')
      .send(
        renderApprovalPage({
          title: 'Invoice Not Found',
          heading: 'Invoice not found',
          message: 'This invoice could not be found.',
        })
      );
    return;
  }

  if (invoice.status !== 'Pending Approval') {
    res
      .status(200)
      .type('html')
      .send(
        renderApprovalPage({
          title: 'Already Processed',
          heading: `Invoice ${invoice.invoice_number} is already ${invoice.status}`,
          message: 'No further action is required.',
        })
      );
    return;
  }

  const totalFmt = formatCurrency(Number(invoice.grand_total), invoice.currency || 'INR');
  const isApprove = actionRaw === 'approve';

  res
    .status(200)
    .type('html')
    .send(
      renderApprovalPage({
        title: isApprove ? 'Confirm Approve & Send' : 'Confirm Reject',
        heading: isApprove
          ? `Approve & send ${invoice.invoice_number}?`
          : `Reject ${invoice.invoice_number}?`,
        message: isApprove
          ? `Confirm to generate the PDF, email ${invoice.client_name} (${totalFmt}), and archive it to your Google Drive.`
          : `Confirm to mark ${invoice.invoice_number} for ${invoice.client_name} (${totalFmt}) as Rejected. No email will be sent to the client.`,
        form: {
          actionUrl: `/api/v1/invoices/${encodeURIComponent(invoiceId)}/approval`,
          invoiceId,
          action: actionRaw,
          exp: expRaw,
          sig: sigRaw,
          buttonLabel: isApprove ? 'Confirm Approve & Send' : 'Confirm Reject',
          buttonBg: isApprove ? '#18181b' : '#b91c1c',
        },
      })
    );
});

/**
 * POST /api/v1/invoices/:id/approval
 * Executes the signed email approval confirmation.
 */
invoicesRouter.post('/:id/approval', async (req, res) => {
  const invoiceIdParsed = uuidParamSchema.safeParse(req.params.id);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const actionRaw =
    typeof body.action === 'string'
      ? body.action
      : typeof req.query.action === 'string'
        ? req.query.action
        : '';
  const expRaw =
    typeof body.exp === 'string'
      ? body.exp
      : typeof req.query.exp === 'string'
        ? req.query.exp
        : '';
  const sigRaw =
    typeof body.sig === 'string'
      ? body.sig
      : typeof req.query.sig === 'string'
        ? req.query.sig
        : '';

  if (
    !invoiceIdParsed.success ||
    (actionRaw !== 'approve' && actionRaw !== 'reject') ||
    !expRaw ||
    !sigRaw
  ) {
    res
      .status(400)
      .type('html')
      .send(
        renderApprovalPage({
          title: 'Invalid Request',
          heading: 'Invalid confirmation request',
          message: 'Required approval parameters are missing.',
        })
      );
    return;
  }

  const invoiceId = invoiceIdParsed.data;
  const exp = Number(expRaw);
  if (
    !verifyApprovalAction(invoiceId, actionRaw, exp, sigRaw, env.APPROVAL_HMAC_SECRET)
  ) {
    res
      .status(403)
      .type('html')
      .send(
        renderApprovalPage({
          title: 'Link Expired',
          heading: 'Approval signature invalid or expired',
          message: 'Please review this invoice directly in your dashboard.',
        })
      );
    return;
  }

  const { data: invoiceRow } = await supabaseAdmin
    .from('invoices')
    .select('*')
    .eq('invoice_id', invoiceId)
    .maybeSingle();

  if (!invoiceRow || !invoiceRow.owner_id) {
    res
      .status(404)
      .type('html')
      .send(
        renderApprovalPage({
          title: 'Not Found',
          heading: 'Invoice not found',
          message: 'The invoice no longer exists.',
        })
      );
    return;
  }

  const invoice = invoiceRow as InvoiceRow;
  if (invoice.status !== 'Pending Approval') {
    res
      .status(200)
      .type('html')
      .send(
        renderApprovalPage({
          title: 'Already Processed',
          heading: `Invoice ${invoice.invoice_number} is already ${invoice.status}`,
          message: 'No further action is required.',
        })
      );
    return;
  }

  if (actionRaw === 'reject') {
    await rejectInvoice(invoice, 'email');
    res
      .status(200)
      .type('html')
      .send(
        renderApprovalPage({
          title: 'Invoice Rejected',
          heading: `Invoice ${invoice.invoice_number} rejected`,
          message: 'This invoice has been marked Rejected and was not sent to the client.',
        })
      );
    return;
  }

  const settings = await ensureStudioSettings(invoice.owner_id);
  const delivered = await deliverInvoice(invoice, settings);

  res
    .status(200)
    .type('html')
    .send(
      renderApprovalPage({
        title: 'Invoice Sent',
        heading: `Invoice ${delivered.invoice_number} sent`,
        message: `Your invoice (${delivered.grand_total_formatted}) has been emailed to ${invoice.client_email}${delivered.pdf_drive_url ? ' and archived to Google Drive.' : '.'}`,
      })
    );
});

/**
 * POST /api/v1/invoices/:id/approve (JWT-authenticated dashboard action)
 */
invoicesRouter.post('/:id/approve', verifySupabaseJwt, async (req, res) => {
  const ownerId = req.user!.id;
  const invoiceId = uuidParamSchema.parse(req.params.id);

  const { data: invoiceRow, error } = await supabaseAdmin
    .from('invoices')
    .select('*')
    .eq('invoice_id', invoiceId)
    .eq('owner_id', ownerId)
    .maybeSingle();

  if (error) {
    throw new HttpError(500, 'DB_ERROR', 'Failed to load invoice.');
  }
  if (!invoiceRow) {
    throw new HttpError(404, 'NOT_FOUND', 'Invoice not found for this account.');
  }

  const settings = await ensureStudioSettings(ownerId, req.user?.email ?? '');
  const delivered = await deliverInvoice(invoiceRow as InvoiceRow, settings);
  res.status(200).json(delivered);
});

/**
 * POST /api/v1/invoices/:id/reject (JWT-authenticated dashboard action)
 */
invoicesRouter.post('/:id/reject', verifySupabaseJwt, async (req, res) => {
  const ownerId = req.user!.id;
  const invoiceId = uuidParamSchema.parse(req.params.id);

  const { data: invoiceRow, error } = await supabaseAdmin
    .from('invoices')
    .select('*')
    .eq('invoice_id', invoiceId)
    .eq('owner_id', ownerId)
    .maybeSingle();

  if (error) {
    throw new HttpError(500, 'DB_ERROR', 'Failed to load invoice.');
  }
  if (!invoiceRow) {
    throw new HttpError(404, 'NOT_FOUND', 'Invoice not found for this account.');
  }

  const rejected = await rejectInvoice(invoiceRow as InvoiceRow, 'dashboard');
  res.status(200).json(rejected);
});

/**
 * POST /api/v1/invoices/preview-html
 * Renders live HTML preview without saving or sending.
 */
invoicesRouter.post('/preview-html', verifySupabaseJwt, async (req, res) => {
  const ownerId = req.user!.id;
  const body = previewSchema.parse(req.body);
  const settings = await ensureStudioSettings(ownerId, req.user?.email ?? '');

  const issueDate = body.issue_date || getTodayIST();
  const dueDate = computeDueDate(issueDate, body.due_days);
  const currency = body.currency.toUpperCase();
  const math = computeInvoiceMath({
    lineItems: body.line_items,
    currency,
    discount: body.discount,
    taxRate: body.tax_rate,
  });

  const previewInvoice: InvoiceRow = {
    invoice_id: '00000000-0000-0000-0000-000000000000',
    invoice_number: body.invoice_number,
    idempotency_key: 'preview',
    dedupe_hash: 'preview',
    client_id: 'preview',
    client_name: body.client.name,
    client_email: body.client.email,
    client_company: body.client.company ?? null,
    client_phone: body.client.phone ?? '',
    client_address: body.client.address ?? '',
    project_context: body.project_context ?? null,
    line_items: math.lineItems,
    currency,
    subtotal: math.subtotal,
    discount: math.discount,
    tax_rate: math.taxRate,
    tax_amount: math.taxAmount,
    grand_total: math.grandTotal,
    issue_date: issueDate,
    due_date: dueDate,
    due_days: body.due_days,
    turnaround_days: 0,
    status: 'Draft',
    pdf_drive_url: null,
    reminder_stage: 0,
    audit_log: [],
    owner_id: ownerId,
    paid_at: null,
    style: (body.style ?? null) as InvoiceStyle | null,
    document_type: body.document_type ?? settings.default_document_type ?? 'Proforma Invoice',
    financial_year: null,
    sequence_number: null,
    payment_communication: body.invoice_number,
    amount_in_words: math.amountInWords,
  };

  const html = renderInvoiceHtml(previewInvoice, settings);
  res.status(200).json({ html });
});

/**
 * POST /api/v1/invoices/test-pdf
 * Generates a sample PDF via Gotenberg 9 so owners can verify ₹ glyph & layout rendering.
 */
invoicesRouter.post('/test-pdf', verifySupabaseJwt, async (req, res) => {
  const ownerId = req.user!.id;
  const body = previewSchema.parse(req.body);
  const settings = await ensureStudioSettings(ownerId, req.user?.email ?? '');

  const issueDate = body.issue_date || getTodayIST();
  const dueDate = computeDueDate(issueDate, body.due_days);
  const currency = body.currency.toUpperCase();
  const math = computeInvoiceMath({
    lineItems: body.line_items,
    currency,
    discount: body.discount,
    taxRate: body.tax_rate,
  });

  const sampleInvoice: InvoiceRow = {
    invoice_id: '00000000-0000-0000-0000-000000000000',
    invoice_number: body.invoice_number,
    idempotency_key: 'test-pdf',
    dedupe_hash: 'test-pdf',
    client_id: 'test-pdf',
    client_name: body.client.name,
    client_email: body.client.email,
    client_company: body.client.company ?? null,
    client_phone: body.client.phone ?? '',
    client_address: body.client.address ?? '',
    project_context: body.project_context ?? null,
    line_items: math.lineItems,
    currency,
    subtotal: math.subtotal,
    discount: math.discount,
    tax_rate: math.taxRate,
    tax_amount: math.taxAmount,
    grand_total: math.grandTotal,
    issue_date: issueDate,
    due_date: dueDate,
    due_days: body.due_days,
    turnaround_days: 0,
    status: 'Draft',
    pdf_drive_url: null,
    reminder_stage: 0,
    audit_log: [],
    owner_id: ownerId,
    paid_at: null,
    style: (body.style ?? null) as InvoiceStyle | null,
    document_type: body.document_type ?? settings.default_document_type ?? 'Proforma Invoice',
    financial_year: null,
    sequence_number: null,
    payment_communication: body.invoice_number,
    amount_in_words: math.amountInWords,
  };

  const html = renderInvoiceHtml(sampleInvoice, settings);
  const pdfBuffer = await convertHtmlToPdf(html);

  res
    .status(200)
    .setHeader('Content-Type', 'application/pdf')
    .setHeader('Content-Disposition', 'inline; filename="invoice-test.pdf"')
    .send(pdfBuffer);
});
