import type { InvoiceRow, StudioSettingsRow, TemplateMode } from '../types.js';
import { amountToWords, formatCurrency, formatDisplayDate } from './invoiceMath.js';

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHexColor(raw: unknown, fallback = '#111111'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(trimmed) ? trimmed : fallback;
}

function resolveProfile(
  invoice: Partial<InvoiceRow>,
  settings: StudioSettingsRow
): {
  studioName: string;
  studioEmail: string;
  studioAddress: string;
  tagline: string;
  bankHolder: string;
  bankAccount: string;
  bankIfsc: string;
  bankName: string;
  bankBranch: string;
  paymentInstructions: string;
} {
  const sp = (invoice.sender_profile ?? {}) as Record<string, unknown>;
  const up = (settings.user_profile ?? {}) as Record<string, unknown>;
  const pick = (...vals: unknown[]): string => {
    for (const v of vals) {
      if (typeof v === 'string' && v.trim().length > 0) return v.trim();
    }
    return '';
  };

  return {
    studioName: pick(sp.display_name, sp.name, settings.display_name, up.name, 'Studio'),
    studioEmail: pick(sp.email, settings.email, up.email),
    studioAddress: pick(sp.address, settings.address, up.address),
    tagline: pick(settings.tagline, 'Editorial · Color Grade · Sound Design'),
    bankHolder: pick(
      sp.bank_account_holder,
      sp.account_holder,
      settings.bank_account_holder,
      up.bank_account_holder,
      up.account_holder
    ),
    bankAccount: pick(
      sp.bank_account_number,
      sp.account_number,
      settings.bank_account_number,
      up.bank_account_number,
      up.account_number
    ),
    bankIfsc: pick(
      sp.bank_ifsc_code,
      sp.ifsc_code,
      settings.bank_ifsc_code,
      up.bank_ifsc_code,
      up.ifsc_code
    ),
    bankName: pick(sp.bank_name, settings.bank_name, up.bank_name),
    bankBranch: pick(sp.bank_branch, settings.bank_branch, up.bank_branch),
    paymentInstructions: pick(settings.payment_instructions, settings.note),
  };
}

function hasAnyBankDetail(profile: ReturnType<typeof resolveProfile>): boolean {
  return Boolean(
    profile.bankHolder ||
      profile.bankAccount ||
      profile.bankIfsc ||
      profile.bankName ||
      profile.bankBranch
  );
}

function renderMultiline(text: string): string {
  return escapeHtml(text).replace(/\r?\n/g, '<br />');
}

function buildLineItemRows(invoice: InvoiceRow, currency: string): string {
  const items = Array.isArray(invoice.line_items) ? invoice.line_items : [];
  return items
    .map((item) => {
      const qty = Number(item.quantity ?? 0);
      const unitPrice = Number(item.unit_price ?? 0);
      const total =
        typeof item.line_total === 'number' && Number.isFinite(item.line_total)
          ? item.line_total
          : qty * unitPrice;
      return `
        <tr>
          <td class="col-desc">${escapeHtml(item.description)}</td>
          <td class="col-num mono">${escapeHtml(qty)}</td>
          <td class="col-num mono">${escapeHtml(formatCurrency(unitPrice, currency))}</td>
          <td class="col-num mono col-total">${escapeHtml(formatCurrency(total, currency))}</td>
        </tr>
      `;
    })
    .join('');
}

function buildBankBlock(
  profile: ReturnType<typeof resolveProfile>,
  showAlwaysInProforma: boolean
): string {
  const anyFilled = hasAnyBankDetail(profile);
  if (!anyFilled && !showAlwaysInProforma) return '';

  const rows: Array<[string, string]> = [];
  if (profile.bankHolder) rows.push(['Account Holder', profile.bankHolder]);
  if (profile.bankAccount) rows.push(['Account No.', profile.bankAccount]);
  if (profile.bankIfsc) rows.push(['IFSC Code', profile.bankIfsc]);
  if (profile.bankName) rows.push(['Bank', profile.bankName]);
  if (profile.bankBranch) rows.push(['Branch', profile.bankBranch]);

  if (rows.length === 0) {
    return `
      <div class="bank-box">
        <div class="label">Bank Details</div>
        <div class="muted">Bank details not configured yet. Update in Settings.</div>
      </div>
    `;
  }

  return `
    <div class="bank-box">
      <div class="label">Bank Details</div>
      ${rows
        .map(
          ([k, v]) =>
            `<div class="bank-row"><span class="bank-k">${escapeHtml(k)}:</span> <span class="mono">${escapeHtml(v)}</span></div>`
        )
        .join('')}
    </div>
  `;
}

/**
 * Renders an escaped, Gotenberg 9-ready A4 HTML invoice document.
 * Supports template_mode: 'bank_proforma' | 'minimalist' | 'blank'.
 */
export function renderInvoiceHtml(
  invoice: InvoiceRow,
  settings: StudioSettingsRow
): string {
  const mergedStyle = {
    ...(settings.invoice_style ?? {}),
    ...(invoice.style ?? {}),
  };

  const modeRaw = mergedStyle.template_mode;
  const templateMode: TemplateMode =
    modeRaw === 'minimalist' || modeRaw === 'blank' || modeRaw === 'bank_proforma'
      ? modeRaw
      : 'bank_proforma';

  const showBankDetails =
    templateMode !== 'blank' &&
    mergedStyle.show_bank_details !== false &&
    (templateMode === 'bank_proforma' || true);

  const accentColor = sanitizeHexColor(mergedStyle.accent_color, '#111111');
  const currency = (invoice.currency || settings.default_currency || 'INR').toUpperCase();
  const docType =
    invoice.document_type || settings.default_document_type || 'Proforma Invoice';
  const issueDateFmt = formatDisplayDate(invoice.issue_date, currency);
  const dueDateFmt = formatDisplayDate(invoice.due_date, currency);
  const paymentRef = invoice.payment_communication || invoice.invoice_number;
  const words = invoice.amount_in_words || amountToWords(Number(invoice.grand_total), currency);
  const profile = resolveProfile(invoice, settings);
  const footerNote =
    typeof mergedStyle.footer_note === 'string' && mergedStyle.footer_note.trim()
      ? mergedStyle.footer_note.trim()
      : profile.paymentInstructions;

  const shouldRenderBank =
    showBankDetails && (hasAnyBankDetail(profile) || templateMode === 'bank_proforma');

  const bankHtml = shouldRenderBank
    ? buildBankBlock(profile, templateMode === 'bank_proforma')
    : '';

  const subtotalFmt = formatCurrency(Number(invoice.subtotal), currency);
  const discountVal = Number(invoice.discount || 0);
  const discountFmt = formatCurrency(discountVal, currency);
  const taxRate = Number(invoice.tax_rate || 0);
  const taxAmtFmt = formatCurrency(Number(invoice.tax_amount), currency);
  const grandTotalFmt = formatCurrency(Number(invoice.grand_total), currency);

  const rowsHtml = buildLineItemRows(invoice, currency);

  const commonHead = `
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(docType)} ${escapeHtml(invoice.invoice_number)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&family=Noto+Sans:wght@400;500;600;700&display=swap"
      rel="stylesheet"
    />
  `;

  if (templateMode === 'bank_proforma') {
    return `<!doctype html>
<html lang="en">
<head>
  ${commonHead}
  <style>
    @page { size: A4; margin: 16mm 14mm 16mm 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      color: #141414;
      background: #ffffff;
      font-family: "Noto Sans", "Inter", "DejaVu Sans", Arial, sans-serif;
      font-size: 12px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }
    .mono {
      font-family: "JetBrains Mono", "Noto Sans", "DejaVu Sans Mono", monospace;
      font-variant-numeric: tabular-nums;
    }
    .sheet { width: 100%; }
    .top-bar { height: 4px; background: ${accentColor}; margin-bottom: 18px; }
    .header-grid {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 20px;
      padding-bottom: 16px;
      border-bottom: 1px solid #d4d4d8;
    }
    .studio-name { font-size: 20px; font-weight: 700; letter-spacing: -0.02em; margin: 0 0 4px 0; }
    .studio-meta { font-size: 11px; color: #3f3f46; line-height: 1.45; }
    .bank-box {
      min-width: 240px;
      max-width: 280px;
      padding: 10px 12px;
      border: 1px solid #d4d4d8;
      border-radius: 6px;
      background: #fafafa;
      font-size: 10.5px;
      line-height: 1.45;
    }
    .label {
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #52525b;
      margin-bottom: 4px;
    }
    .bank-row { margin: 1px 0; }
    .bank-k { font-weight: 600; color: #27272a; }
    .muted { color: #71717a; }
    .doc-title-block {
      margin: 20px 0 16px 0;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
    }
    .doc-title {
      font-size: 22px;
      font-weight: 700;
      color: ${accentColor};
      margin: 0;
      letter-spacing: -0.02em;
    }
    .doc-meta-grid {
      display: grid;
      grid-template-columns: repeat(3, auto);
      gap: 18px;
      text-align: right;
    }
    .meta-val { font-size: 12px; font-weight: 600; color: #18181b; }
    .bill-to {
      margin-bottom: 18px;
      padding: 12px 14px;
      border-left: 3px solid ${accentColor};
      background: #f8fafc;
    }
    .client-name { font-size: 14px; font-weight: 700; margin: 0 0 2px 0; }
    .client-meta { font-size: 11px; color: #3f3f46; }
    .context-box {
      margin-bottom: 14px;
      font-size: 11px;
      color: #3f3f46;
      padding: 8px 12px;
      border: 1px dashed #cbd5e1;
      border-radius: 4px;
    }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    thead th {
      text-align: left;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #3f3f46;
      padding: 9px 10px;
      border-top: 1.5px solid #18181b;
      border-bottom: 1px solid #18181b;
      background: #f4f4f5;
    }
    tbody td {
      padding: 10px;
      border-bottom: 1px solid #e4e4e7;
      vertical-align: top;
      font-size: 11.5px;
    }
    .col-desc { width: 52%; }
    .col-num { text-align: right; white-space: nowrap; }
    .col-total { font-weight: 600; }
    .summary-wrap {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 24px;
      margin-top: 18px;
    }
    .payment-notes {
      flex: 1;
      font-size: 11px;
      color: #27272a;
    }
    .pay-ref {
      display: inline-block;
      margin-top: 4px;
      padding: 4px 8px;
      border: 1px solid #d4d4d8;
      border-radius: 4px;
      background: #fafafa;
      font-weight: 600;
    }
    .words-box {
      margin-top: 12px;
      padding: 9px 12px;
      background: #fafafa;
      border: 1px solid #e4e4e7;
      border-radius: 4px;
    }
    .words-val { font-size: 11.5px; font-weight: 600; color: #18181b; }
    .totals {
      width: 240px;
      border-collapse: collapse;
    }
    .totals td {
      padding: 6px 8px;
      font-size: 11.5px;
      border-bottom: 1px solid #e4e4e7;
    }
    .totals .grand td {
      border-top: 2px solid ${accentColor};
      border-bottom: 2px solid ${accentColor};
      font-size: 13.5px;
      font-weight: 700;
      padding: 9px 8px;
      background: #fafafa;
    }
    .footer {
      margin-top: 28px;
      padding-top: 12px;
      border-top: 1px solid #e4e4e7;
      font-size: 10.5px;
      color: #52525b;
      display: flex;
      justify-content: space-between;
      gap: 16px;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="top-bar"></div>
    <div class="header-grid">
      <div>
        <h1 class="studio-name">${escapeHtml(profile.studioName)}</h1>
        <div class="studio-meta">
          ${profile.studioAddress ? `<div>${renderMultiline(profile.studioAddress)}</div>` : ''}
          ${profile.studioEmail ? `<div>${escapeHtml(profile.studioEmail)}</div>` : ''}
          ${profile.tagline ? `<div class="muted" style="margin-top:3px;">${escapeHtml(profile.tagline)}</div>` : ''}
        </div>
      </div>
      ${bankHtml}
    </div>

    <div class="doc-title-block">
      <div>
        <div class="label">Document</div>
        <h2 class="doc-title">${escapeHtml(docType)} <span class="mono">${escapeHtml(invoice.invoice_number)}</span></h2>
      </div>
      <div class="doc-meta-grid">
        <div>
          <div class="label">Invoice Date</div>
          <div class="meta-val mono">${escapeHtml(issueDateFmt)}</div>
        </div>
        <div>
          <div class="label">Due Date</div>
          <div class="meta-val mono">${escapeHtml(dueDateFmt)}</div>
        </div>
        <div>
          <div class="label">Currency</div>
          <div class="meta-val mono">${escapeHtml(currency)}</div>
        </div>
      </div>
    </div>

    <div class="bill-to">
      <div class="label">Bill To</div>
      <div class="client-name">${escapeHtml(invoice.client_name)}</div>
      <div class="client-meta">
        ${invoice.client_company ? `<div>${escapeHtml(invoice.client_company)}</div>` : ''}
        ${invoice.client_address ? `<div>${renderMultiline(invoice.client_address)}</div>` : ''}
        <div>${escapeHtml(invoice.client_email)}${invoice.client_phone ? ` · ${escapeHtml(invoice.client_phone)}` : ''}</div>
      </div>
    </div>

    ${invoice.project_context ? `<div class="context-box"><strong>Project Scope:</strong> ${escapeHtml(invoice.project_context)}</div>` : ''}

    <table>
      <thead>
        <tr>
          <th class="col-desc">Description</th>
          <th class="col-num">Qty</th>
          <th class="col-num">Unit Price</th>
          <th class="col-num">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="summary-wrap">
      <div class="payment-notes">
        <div class="label">Payment Communication</div>
        <div class="pay-ref mono">${escapeHtml(paymentRef)}</div>
        <div class="words-box">
          <div class="label">Total amount in words</div>
          <div class="words-val">${escapeHtml(words)}</div>
        </div>
      </div>

      <table class="totals">
        <tbody>
          <tr>
            <td>Subtotal</td>
            <td class="col-num mono">${escapeHtml(subtotalFmt)}</td>
          </tr>
          ${
            discountVal > 0
              ? `<tr><td>Discount</td><td class="col-num mono">-${escapeHtml(discountFmt)}</td></tr>`
              : ''
          }
          <tr>
            <td>Tax (${escapeHtml(taxRate)}%)</td>
            <td class="col-num mono">${escapeHtml(taxAmtFmt)}</td>
          </tr>
          <tr class="grand">
            <td>Total Due</td>
            <td class="col-num mono">${escapeHtml(grandTotalFmt)}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="footer">
      <div>${footerNote ? renderMultiline(footerNote) : `Please quote ${escapeHtml(paymentRef)} as payment reference.`}</div>
      <div class="mono">${escapeHtml(profile.studioName)}</div>
    </div>
  </div>
</body>
</html>`;
  }

  // 'minimalist' and 'blank' share the crisp editorial layout; 'blank' omits bank details.
  return `<!doctype html>
<html lang="en">
<head>
  ${commonHead}
  <style>
    @page { size: A4; margin: 16mm 14mm 16mm 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      color: #111111;
      background: #ffffff;
      font-family: "Noto Sans", "Inter", "DejaVu Sans", Arial, sans-serif;
      font-size: 12px;
      line-height: 1.5;
    }
    .mono {
      font-family: "JetBrains Mono", "Noto Sans", "DejaVu Sans Mono", monospace;
      font-variant-numeric: tabular-nums;
    }
    .topbar { height: 4px; background: ${accentColor}; margin-bottom: 22px; }
    .head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 20px;
      margin-bottom: 24px;
    }
    .brand { font-size: 22px; font-weight: 700; letter-spacing: -0.03em; margin: 0; }
    .tagline { font-size: 10.5px; color: #52525b; text-transform: uppercase; letter-spacing: 0.08em; margin-top: 3px; }
    .inv-badge { text-align: right; }
    .inv-label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; color: #71717a; }
    .inv-num { font-size: 18px; font-weight: 700; margin-top: 2px; }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 12px;
      padding: 12px 0;
      border-top: 1px solid #18181b;
      border-bottom: 1px solid #e4e4e7;
      margin-bottom: 20px;
    }
    .label {
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #71717a;
      margin-bottom: 3px;
    }
    .val { font-size: 12px; font-weight: 600; }
    .parties {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 20px;
      margin-bottom: 20px;
    }
    .party-name { font-size: 14px; font-weight: 700; margin-bottom: 2px; }
    .party-meta { font-size: 11px; color: #3f3f46; }
    .context-box {
      padding: 10px 12px;
      border: 1px solid #e4e4e7;
      background: #fafafa;
      border-radius: 4px;
      font-size: 11px;
      margin-bottom: 18px;
    }
    table { width: 100%; border-collapse: collapse; }
    thead th {
      text-align: left;
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #52525b;
      padding: 8px 10px;
      border-bottom: 1.5px solid #18181b;
    }
    tbody td {
      padding: 10px;
      border-bottom: 1px solid #e4e4e7;
      font-size: 11.5px;
      vertical-align: top;
    }
    .col-desc { width: 52%; }
    .col-num { text-align: right; white-space: nowrap; }
    .col-total { font-weight: 600; }
    .bottom-grid {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 24px;
      margin-top: 20px;
    }
    .bank-box {
      max-width: 300px;
      padding: 10px 12px;
      border: 1px solid #e4e4e7;
      border-radius: 4px;
      font-size: 10.5px;
      background: #fafafa;
    }
    .bank-row { margin: 2px 0; }
    .bank-k { font-weight: 600; }
    .muted { color: #71717a; }
    .totals { width: 240px; border-collapse: collapse; }
    .totals td { padding: 6px 8px; border-bottom: 1px solid #e4e4e7; font-size: 11.5px; }
    .totals .grand td {
      border-top: 2px solid ${accentColor};
      border-bottom: 2px solid ${accentColor};
      font-weight: 700;
      font-size: 13.5px;
      padding: 9px 8px;
    }
    .words {
      margin-top: 14px;
      font-size: 11px;
      color: #3f3f46;
    }
    .footer {
      margin-top: 30px;
      padding-top: 12px;
      border-top: 1px solid #e4e4e7;
      font-size: 10.5px;
      color: #52525b;
    }
  </style>
</head>
<body>
  <div class="topbar"></div>
  <div class="head">
    <div>
      <h1 class="brand">${escapeHtml(profile.studioName)}</h1>
      ${profile.tagline ? `<div class="tagline">${escapeHtml(profile.tagline)}</div>` : ''}
    </div>
    <div class="inv-badge">
      <div class="inv-label">${escapeHtml(docType)}</div>
      <div class="inv-num mono">${escapeHtml(invoice.invoice_number)}</div>
    </div>
  </div>

  <div class="meta-grid">
    <div>
      <div class="label">Issue Date</div>
      <div class="val mono">${escapeHtml(issueDateFmt)}</div>
    </div>
    <div>
      <div class="label">Due Date</div>
      <div class="val mono">${escapeHtml(dueDateFmt)}</div>
    </div>
    <div>
      <div class="label">Terms</div>
      <div class="val mono">Net ${escapeHtml(invoice.due_days ?? 7)}</div>
    </div>
    <div>
      <div class="label">Currency</div>
      <div class="val mono">${escapeHtml(currency)}</div>
    </div>
  </div>

  <div class="parties">
    <div>
      <div class="label">From</div>
      <div class="party-name">${escapeHtml(profile.studioName)}</div>
      <div class="party-meta">
        ${profile.studioAddress ? `<div>${renderMultiline(profile.studioAddress)}</div>` : ''}
        ${profile.studioEmail ? `<div>${escapeHtml(profile.studioEmail)}</div>` : ''}
      </div>
    </div>
    <div>
      <div class="label">Bill To</div>
      <div class="party-name">${escapeHtml(invoice.client_name)}</div>
      <div class="party-meta">
        ${invoice.client_company ? `<div>${escapeHtml(invoice.client_company)}</div>` : ''}
        ${invoice.client_address ? `<div>${renderMultiline(invoice.client_address)}</div>` : ''}
        <div>${escapeHtml(invoice.client_email)}${invoice.client_phone ? ` · ${escapeHtml(invoice.client_phone)}` : ''}</div>
      </div>
    </div>
  </div>

  ${invoice.project_context ? `<div class="context-box"><div class="label">Project Context</div><div>${escapeHtml(invoice.project_context)}</div></div>` : ''}

  <table>
    <thead>
      <tr>
        <th class="col-desc">Description</th>
        <th class="col-num">Qty</th>
        <th class="col-num">Unit Price</th>
        <th class="col-num">Amount</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <div class="bottom-grid">
    <div>
      ${bankHtml}
      <div class="words"><strong>Amount in words:</strong> ${escapeHtml(words)}</div>
    </div>
    <table class="totals">
      <tbody>
        <tr>
          <td>Subtotal</td>
          <td class="col-num mono">${escapeHtml(subtotalFmt)}</td>
        </tr>
        ${
          discountVal > 0
            ? `<tr><td>Discount</td><td class="col-num mono">-${escapeHtml(discountFmt)}</td></tr>`
            : ''
        }
        <tr>
          <td>Tax (${escapeHtml(taxRate)}%)</td>
          <td class="col-num mono">${escapeHtml(taxAmtFmt)}</td>
        </tr>
        <tr class="grand">
          <td>Total Due</td>
          <td class="col-num mono">${escapeHtml(grandTotalFmt)}</td>
        </tr>
      </tbody>
    </table>
  </div>

  <div class="footer">
    ${footerNote ? renderMultiline(footerNote) : `Payment reference: ${escapeHtml(paymentRef)}. Thank you for your business.`}
  </div>
</body>
</html>`;
}
