import { jsPDF } from "jspdf";
import {
  fmtDate,
  totalsOf,
  type Client,
  type Currency,
  type Invoice,
} from "./data";

/* --------------------------------------------------- security sanitizers */

const FORMULA_PREFIX = /^[\s]*[=+\-@\t\r]/;

/**
 * Prevents CSV / Excel formula injection (CWE-1236) when opened in spreadsheet tools.
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  const raw = String(value ?? "").replace(/\r?\n/g, " ").trim();
  if (FORMULA_PREFIX.test(raw)) {
    return `'${raw}`;
  }
  return raw;
}

export function escapeCsvField(value: unknown): string {
  const safe = sanitizeSpreadsheetCell(value);
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function escapeXml(value: unknown): string {
  return sanitizeSpreadsheetCell(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/\.{2,}/g, "_")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_{2,}/g, "_")
    .replace(/^[._]+|[._]+$/g, "");
  return cleaned.slice(0, 80) || "export";
}

/**
 * Standard PDF core fonts (Helvetica) use WinAnsi encoding where ₹ is unsupported.
 * Use ASCII-safe currency prefixes for PDF rendering.
 */
export function pdfMoney(n: number, currency: Currency): string {
  const amount = (Number.isFinite(n) ? n : 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const prefix: Record<Currency, string> = {
    USD: "$",
    EUR: "EUR ",
    GBP: "GBP ",
    INR: "INR ",
  };
  return `${prefix[currency] ?? `${currency} `}${amount}`;
}

/* --------------------------------------------------- client data exports */

export interface ClientExportRow {
  id: string;
  name: string;
  company: string;
  email: string;
  phone: string;
  address: string;
  currency: Currency;
  tax_rate: number;
  invoice_count: number;
  total_billed: number;
  paid_amount: number;
  outstanding_amount: number;
}

export function buildClientExportRows(clients: Client[], invoices: Invoice[]): ClientExportRow[] {
  return clients.map((c) => {
    const clientInvoices = invoices.filter((i) => i.client_id === c.id);
    let totalBilled = 0;
    let paidAmount = 0;
    for (const inv of clientInvoices) {
      const total = totalsOf(inv).total;
      totalBilled += total;
      if (inv.status === "paid") {
        paidAmount += total;
      }
    }
    const round2 = (n: number) => Math.round(n * 100) / 100;
    return {
      id: c.id,
      name: c.name,
      company: c.company,
      email: c.email,
      phone: c.phone || "—",
      address: c.address || "—",
      currency: c.currency,
      tax_rate: c.tax_rate,
      invoice_count: clientInvoices.length,
      total_billed: round2(totalBilled),
      paid_amount: round2(paidAmount),
      outstanding_amount: round2(totalBilled - paidAmount),
    };
  });
}

const CLIENT_HEADERS = [
  "Client ID",
  "Name",
  "Company",
  "Email-ID",
  "Mobile Number",
  "Address",
  "Currency",
  "Tax Rate (%)",
  "Invoices",
  "Total Billed",
  "Paid Amount",
  "Outstanding Amount",
];

export function buildClientsCsv(clients: Client[], invoices: Invoice[]): string {
  const rows = buildClientExportRows(clients, invoices);
  const lines = [
    CLIENT_HEADERS.map(escapeCsvField).join(","),
    ...rows.map((r) =>
      [
        escapeCsvField(r.id),
        escapeCsvField(r.name),
        escapeCsvField(r.company),
        escapeCsvField(r.email),
        escapeCsvField(r.phone),
        escapeCsvField(r.address),
        escapeCsvField(r.currency),
        r.tax_rate.toString(),
        r.invoice_count.toString(),
        r.total_billed.toFixed(2),
        r.paid_amount.toFixed(2),
        r.outstanding_amount.toFixed(2),
      ].join(","),
    ),
  ];
  return lines.join("\r\n");
}

export function buildClientsExcelXml(clients: Client[], invoices: Invoice[]): string {
  const rows = buildClientExportRows(clients, invoices);
  const headerCells = CLIENT_HEADERS.map(
    (h) => `<Cell ss:StyleID="header"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`,
  ).join("");

  const bodyRows = rows
    .map(
      (r) => `<Row>
        <Cell><Data ss:Type="String">${escapeXml(r.id)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(r.name)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(r.company)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(r.email)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(r.phone)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(r.address)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(r.currency)}</Data></Cell>
        <Cell><Data ss:Type="Number">${Number(r.tax_rate) || 0}</Data></Cell>
        <Cell><Data ss:Type="Number">${r.invoice_count}</Data></Cell>
        <Cell><Data ss:Type="Number">${r.total_billed.toFixed(2)}</Data></Cell>
        <Cell><Data ss:Type="Number">${r.paid_amount.toFixed(2)}</Data></Cell>
        <Cell><Data ss:Type="Number">${r.outstanding_amount.toFixed(2)}</Data></Cell>
      </Row>`,
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="header">
      <Font ss:Bold="1"/>
    </Style>
  </Styles>
  <Worksheet ss:Name="Clients">
    <Table>
      <Row>${headerCells}</Row>
      ${bodyRows}
    </Table>
  </Worksheet>
</Workbook>`;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = sanitizeFilename(filename);
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadClientsCsv(clients: Client[], invoices: Invoice[]) {
  const csv = "\uFEFF" + buildClientsCsv(clients, invoices);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const stamp = new Date().toISOString().slice(0, 10);
  triggerBlobDownload(blob, `cutroom-clients-${stamp}.csv`);
}

export function downloadClientsExcel(clients: Client[], invoices: Invoice[]) {
  const xml = buildClientsExcelXml(clients, invoices);
  const blob = new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8;" });
  const stamp = new Date().toISOString().slice(0, 10);
  triggerBlobDownload(blob, `cutroom-clients-${stamp}.xls`);
}

/* ---------------------------------------------------- invoice PDF export */

export function createInvoicePdf(inv: Invoice, client?: Client): jsPDF {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 48;
  let y = 54;

  // Brand header
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(17, 17, 17);
  doc.text("CUT/ROOM", margin, y);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(100, 116, 139);
  doc.text("Editor's Invoicing & Post-Production Desk", margin, y + 15);

  // Invoice ID & Status on right
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(17, 17, 17);
  doc.text(inv.id, pageWidth - margin, y, { align: "right" });

  doc.setFontSize(9.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`STATUS: ${inv.status.toUpperCase()}`, pageWidth - margin, y + 16, { align: "right" });

  y += 40;
  doc.setDrawColor(229, 231, 235);
  doc.setLineWidth(1);
  doc.line(margin, y, pageWidth - margin, y);

  // Billed To & Metadata
  y += 24;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text("BILLED TO", margin, y);
  doc.text("INVOICE DETAILS", pageWidth - margin, y, { align: "right" });

  y += 16;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(17, 17, 17);
  doc.text(client?.name || "Client", margin, y);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);

  const emailVal = inv.billing_email || client?.email || "—";
  const phoneVal = inv.billing_phone || client?.phone || "—";
  const addressVal = inv.billing_address || client?.address || "—";

  let leftY = y + 15;
  if (client?.company) {
    doc.text(client.company, margin, leftY);
    leftY += 14;
  }
  doc.text(`Email-ID: ${emailVal}`, margin, leftY);
  leftY += 14;
  doc.text(`Mobile: ${phoneVal}`, margin, leftY);
  leftY += 14;
  doc.text(`Address: ${addressVal.slice(0, 72)}`, margin, leftY);

  const terms = inv.due_days === 0 ? "Due on receipt" : `Net ${inv.due_days}`;
  doc.text(`Issued: ${fmtDate(inv.created_at)}`, pageWidth - margin, y, { align: "right" });
  doc.text(`Due: ${fmtDate(inv.due_date)} (${terms})`, pageWidth - margin, y + 15, { align: "right" });
  doc.text(`Currency: ${inv.currency}`, pageWidth - margin, y + 30, { align: "right" });

  y = Math.max(leftY + 20, y + 52);

  if (inv.project_context && inv.project_context.trim()) {
    doc.setFillColor(250, 249, 246);
    doc.roundedRect(margin, y, pageWidth - margin * 2, 36, 4, 4, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text("PROJECT CONTEXT", margin + 12, y + 13);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(17, 17, 17);
    doc.text(inv.project_context.slice(0, 110), margin + 12, y + 27);
    y += 52;
  }

  // Table Header
  doc.setFillColor(17, 17, 17);
  doc.rect(margin, y, pageWidth - margin * 2, 24, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text("#", margin + 10, y + 15);
  doc.text("DESCRIPTION", margin + 32, y + 15);
  doc.text("QTY", pageWidth - margin - 170, y + 15, { align: "right" });
  doc.text("UNIT PRICE", pageWidth - margin - 85, y + 15, { align: "right" });
  doc.text("AMOUNT", pageWidth - margin - 10, y + 15, { align: "right" });

  y += 24;

  // Table Rows
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(17, 17, 17);

  inv.line_items.forEach((item, index) => {
    const rowHeight = 26;
    if (y + rowHeight > 740) {
      doc.addPage();
      y = 54;
    }
    if (index % 2 === 1) {
      doc.setFillColor(250, 249, 246);
      doc.rect(margin, y, pageWidth - margin * 2, rowHeight, "F");
    }
    const lineTotal = (Number(item.quantity) || 0) * (Number(item.unit_price) || 0);
    doc.setTextColor(100, 116, 139);
    doc.text(String(index + 1).padStart(2, "0"), margin + 10, y + 17);
    doc.setTextColor(17, 17, 17);
    doc.text((item.description || "Service").slice(0, 56), margin + 32, y + 17);
    doc.text(String(item.quantity), pageWidth - margin - 170, y + 17, { align: "right" });
    doc.text(pdfMoney(item.unit_price, inv.currency), pageWidth - margin - 85, y + 17, { align: "right" });
    doc.setFont("helvetica", "bold");
    doc.text(pdfMoney(lineTotal, inv.currency), pageWidth - margin - 10, y + 17, { align: "right" });
    doc.setFont("helvetica", "normal");

    doc.setDrawColor(229, 231, 235);
    doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);
    y += rowHeight;
  });

  // Totals section
  y += 18;
  const totals = totalsOf(inv);
  const labelX = pageWidth - margin - 165;
  const valueX = pageWidth - margin - 10;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text("Subtotal", labelX, y);
  doc.setTextColor(17, 17, 17);
  doc.text(pdfMoney(totals.subtotal, inv.currency), valueX, y, { align: "right" });

  if (totals.discount > 0) {
    y += 18;
    doc.setTextColor(100, 116, 139);
    doc.text("Discount", labelX, y);
    doc.setTextColor(17, 17, 17);
    doc.text(`- ${pdfMoney(totals.discount, inv.currency)}`, valueX, y, { align: "right" });
  }

  if (inv.tax_rate > 0) {
    y += 18;
    doc.setTextColor(100, 116, 139);
    doc.text(`Tax (${inv.tax_rate}%)`, labelX, y);
    doc.setTextColor(17, 17, 17);
    doc.text(pdfMoney(totals.tax, inv.currency), valueX, y, { align: "right" });
  }

  y += 14;
  doc.setDrawColor(17, 17, 17);
  doc.setLineWidth(1.5);
  doc.line(labelX, y, pageWidth - margin, y);

  y += 20;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(17, 17, 17);
  doc.text("TOTAL DUE", labelX, y);
  doc.setFontSize(14);
  doc.text(pdfMoney(totals.total, inv.currency), valueX, y, { align: "right" });

  // Footer
  const footerY = doc.internal.pageSize.getHeight() - 40;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  doc.text(`CUT/ROOM Invoice ${inv.id} · Thank you for your business.`, margin, footerY);

  return doc;
}

export function downloadInvoicePdf(inv: Invoice, client?: Client) {
  const doc = createInvoicePdf(inv, client);
  doc.save(`${sanitizeFilename(inv.id)}.pdf`);
}
