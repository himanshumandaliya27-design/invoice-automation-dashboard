import { jsPDF } from "jspdf";
import {
  amountToWords,
  formatSlashDate,
  hexToRgb,
  normalizeInvoiceStyle,
  normalizeSenderDetails,
  totalsOf,
  type Client,
  type Currency,
  type Invoice,
  type InvoiceStyle,
  type SenderDetails,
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
    const clientInvoices = invoices.filter((i) => i.client_id === c.id && i.status !== "draft");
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

function pdfFontFamily(fontStyle: InvoiceStyle["fontStyle"]): "helvetica" | "times" | "courier" {
  if (fontStyle === "serif") return "times";
  if (fontStyle === "mono") return "courier";
  return "helvetica";
}

function mixWithWhite(rgb: [number, number, number], strength: number): [number, number, number] {
  const s = Math.min(1, Math.max(0, strength));
  return [
    Math.round(255 - (255 - rgb[0]) * s),
    Math.round(255 - (255 - rgb[1]) * s),
    Math.round(255 - (255 - rgb[2]) * s),
  ];
}

function drawDecorativeWaves(doc: jsPDF, rgb: [number, number, number], pageWidth: number, pageHeight: number) {
  const [wr, wg, wb] = mixWithWhite(rgb, 0.2);
  doc.setDrawColor(wr, wg, wb);
  doc.setLineWidth(0.8);

  // Subtle top-right cascading arcs
  for (let i = 0; i < 6; i++) {
    const startX = pageWidth * 0.48 - i * 18;
    const endY = pageHeight * 0.34 - i * 18;
    const pts = 18;
    let prevX = startX;
    let prevY = 0;
    for (let s = 1; s <= pts; s++) {
      const t = s / pts;
      const nx = startX + (pageWidth - startX) * Math.pow(t, 0.72);
      const ny = endY * Math.pow(t, 1.38);
      doc.line(prevX, prevY, nx, ny);
      prevX = nx;
      prevY = ny;
    }
  }

  // Subtle bottom flowing wave bands
  for (let i = 0; i < 5; i++) {
    const baseY = pageHeight - 34 + i * 7;
    const segs = 24;
    let prevX = 0;
    let prevY = baseY + Math.sin(0) * 6;
    for (let s = 1; s <= segs; s++) {
      const nx = (pageWidth * s) / segs;
      const ny = baseY + Math.sin((s / segs) * Math.PI * 1.6 + i * 0.35) * 8;
      doc.line(prevX, prevY, nx, ny);
      prevX = nx;
      prevY = ny;
    }
  }
}

function drawPdfBackground(
  doc: jsPDF,
  style: InvoiceStyle,
  pageWidth: number,
  pageHeight: number,
  margin: number,
) {
  const [bgR, bgG, bgB] = hexToRgb(style.paperColor);
  if (style.paperColor.toUpperCase() !== "#FFFFFF") {
    doc.setFillColor(bgR, bgG, bgB);
    doc.rect(0, 0, pageWidth, pageHeight, "F");
  }

  const acRgb = hexToRgb(style.accentColor);
  drawDecorativeWaves(doc, acRgb, pageWidth, pageHeight);

  // Optional background logo watermark
  if (style.logoDataUrl) {
    try {
      const format = style.logoDataUrl.startsWith("data:image/jpeg") || style.logoDataUrl.startsWith("data:image/jpg")
        ? "JPEG"
        : "PNG";
      const props = doc.getImageProperties(style.logoDataUrl);
      const naturalW = props.width || 1;
      const naturalH = props.height || 1;
      const maxW = (pageWidth - margin * 2) * (style.logoSize / 100);
      const maxH = pageHeight * 0.48;
      const ratio = Math.min(maxW / naturalW, maxH / naturalH);
      const drawW = Math.max(24, naturalW * ratio);
      const drawH = Math.max(24, naturalH * ratio);

      let x = (pageWidth - drawW) / 2;
      let y = (pageHeight - drawH) / 2;
      if (style.logoPosition === "top-right") {
        x = pageWidth - margin - drawW;
        y = 32;
      } else if (style.logoPosition === "top-left") {
        x = margin;
        y = 32;
      } else if (style.logoPosition === "bottom-right") {
        x = pageWidth - margin - drawW;
        y = pageHeight - 64 - drawH;
      }

      const canGState = typeof (doc as unknown as { GState?: unknown }).GState === "function"
        && typeof (doc as unknown as { setGState?: unknown }).setGState === "function";
      if (canGState) {
        const GStateCtor = (doc as unknown as { GState: new (opts: { opacity: number }) => unknown }).GState;
        const setGState = (doc as unknown as { setGState: (s: unknown) => void }).setGState.bind(doc);
        setGState(new GStateCtor({ opacity: style.logoOpacity }));
        doc.addImage(style.logoDataUrl, format, x, y, drawW, drawH);
        setGState(new GStateCtor({ opacity: 1 }));
      } else {
        doc.addImage(style.logoDataUrl, format, x, y, drawW, drawH);
      }
    } catch {
      /* gracefully skip logo if image cannot be decoded in non-browser environment */
    }
  }
}

export function createInvoicePdf(
  inv: Invoice,
  client?: Client,
  fallbackStyle?: InvoiceStyle,
  fallbackSender?: SenderDetails,
): jsPDF {
  const style = normalizeInvoiceStyle(inv.style ?? fallbackStyle);
  const sender = normalizeSenderDetails(inv.sender ?? fallbackSender);
  const font = pdfFontFamily(style.fontStyle);
  const acRgb = hexToRgb(style.accentColor);
  const [acR, acG, acB] = acRgb;
  const [bdR, bdG, bdB] = mixWithWhite(acRgb, 0.45);

  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 38;
  const contentWidth = pageWidth - margin * 2;

  drawPdfBackground(doc, style, pageWidth, pageHeight, margin);

  // 1. Top-left User & Bank Details
  let y = 38;
  const topHeaderName = sender.name || style.brandName || "CUT/ROOM";
  doc.setFont(font, "bold");
  doc.setFontSize(10);
  doc.setTextColor(17, 24, 39);
  doc.text(topHeaderName, margin, y);
  y += 13;

  doc.setFont(font, "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(55, 65, 81);
  if (sender.address) {
    const addrLines = doc.splitTextToSize(sender.address, 260) as string[];
    addrLines.slice(0, 3).forEach((line) => {
      doc.text(line, margin, y);
      y += 12.5;
    });
  }
  if (sender.phone) {
    doc.text(sender.phone, margin, y);
    y += 12.5;
  }

  const bankLines: string[] = [];
  if (sender.accountHolderName) bankLines.push(`A/c Holder Name : ${sender.accountHolderName}`);
  if (sender.accountNumber) bankLines.push(`A/c No. - ${sender.accountNumber}`);
  if (sender.ifscCode) bankLines.push(`Ifsc code - ${sender.ifscCode}`);
  if (sender.bankName) bankLines.push(`Bank Name : ${sender.bankName}`);

  if (bankLines.length > 0) {
    y += 8;
    doc.setFont(font, "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(31, 41, 55);
    bankLines.forEach((line) => {
      doc.text(line, margin, y);
      y += 12.5;
    });
  }

  // 2. Centered Heading
  y = Math.max(y + 18, 128);
  const headingTitle = `${sender.invoiceTitle || "Proforma Invoice"} ${inv.id}`;
  doc.setFont(font, "bold");
  doc.setFontSize(17);
  doc.setTextColor(acR, acG, acB);
  doc.text(headingTitle, pageWidth / 2, y, { align: "center" });

  // 3. Left-aligned Billed To / Client Details
  y += 22;
  doc.setFont(font, "bold");
  doc.setFontSize(10);
  doc.setTextColor(17, 24, 39);
  doc.text(client?.name || "Client", margin, y);
  y += 13;

  doc.setFont(font, "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(55, 65, 81);
  if (client?.company && client.company !== "—") {
    doc.text(client.company, margin, y);
    y += 12.5;
  }
  const addressVal = (inv.billing_address || client?.address || "").trim();
  if (addressVal && addressVal !== "—") {
    const clientAddrLines = doc.splitTextToSize(addressVal, 260) as string[];
    clientAddrLines.slice(0, 4).forEach((line) => {
      doc.text(line, margin, y);
      y += 12.5;
    });
  }
  const phoneVal = (inv.billing_phone || client?.phone || "").trim();
  if (phoneVal && phoneVal !== "—") {
    doc.text(phoneVal, margin, y);
    y += 12.5;
  }
  const emailVal = (inv.billing_email || client?.email || "").trim();
  if (emailVal && emailVal !== "—") {
    doc.text(emailVal, margin, y);
    y += 12.5;
  }

  // 4. Soft Tinted Rounded Date Bar
  y += 10;
  doc.setFillColor(245, 239, 239);
  doc.roundedRect(margin, y, contentWidth, 38, 6, 6, "F");

  doc.setFont(font, "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(17, 24, 39);
  doc.text("Invoice Date", margin + 12, y + 14);
  doc.text("Due Date", pageWidth / 2, y + 14);

  doc.setFont(font, "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(31, 41, 55);
  doc.text(formatSlashDate(inv.created_at), margin + 12, y + 29);
  doc.text(formatSlashDate(inv.due_date), pageWidth / 2, y + 29);

  y += 50;

  // 5. Bordered Line Items Table
  const colQtyRight = pageWidth - margin - 148;
  const colUnitRight = pageWidth - margin - 78;
  const colAmtRight = pageWidth - margin - 10;
  const divQtyLeft = pageWidth - margin - 196;
  const divUnitLeft = pageWidth - margin - 140;
  const divAmtLeft = pageWidth - margin - 72;

  const drawTableHeader = (topY: number) => {
    doc.setFillColor(acR, acG, acB);
    doc.roundedRect(margin, topY, contentWidth, 24, 4, 4, "F");
    // Square bottom edge of header bar so rows attach cleanly
    doc.rect(margin, topY + 14, contentWidth, 10, "F");

    doc.setFont(font, "bold");
    doc.setFontSize(9);
    doc.setTextColor(255, 255, 255);
    doc.text("Description", margin + 10, topY + 15.5);
    doc.text("Quantity", colQtyRight, topY + 15.5, { align: "right" });
    doc.text("Unit Price", colUnitRight, topY + 15.5, { align: "right" });
    doc.text("Amount", colAmtRight, topY + 15.5, { align: "right" });
    return topY + 24;
  };

  y = drawTableHeader(y);

  doc.setFont(font, "normal");
  doc.setFontSize(9.5);

  const safeItems = inv.line_items.length
    ? inv.line_items
    : [{ id: "empty", description: "Editing deliverable", quantity: 1, unit_price: 0 }];

  safeItems.forEach((item) => {
    const descText = item.description || "Service";
    const descLines = (doc.splitTextToSize(descText, divQtyLeft - (margin + 16)) as string[]).slice(0, 3);
    const rowHeight = Math.max(24, descLines.length * 12 + 12);

    if (y + rowHeight > pageHeight - 135) {
      doc.addPage();
      drawPdfBackground(doc, style, pageWidth, pageHeight, margin);
      y = drawTableHeader(48);
    }

    const lineTotal = (Number(item.quantity) || 0) * (Number(item.unit_price) || 0);
    doc.setDrawColor(bdR, bdG, bdB);
    doc.setLineWidth(0.7);
    doc.rect(margin, y, contentWidth, rowHeight, "S");
    doc.line(divQtyLeft, y, divQtyLeft, y + rowHeight);
    doc.line(divUnitLeft, y, divUnitLeft, y + rowHeight);
    doc.line(divAmtLeft, y, divAmtLeft, y + rowHeight);

    doc.setTextColor(31, 41, 55);
    descLines.forEach((line, idx) => {
      doc.text(line, margin + 10, y + 15 + idx * 12);
    });
    doc.text((Number(item.quantity) || 0).toFixed(2), colQtyRight, y + 15, { align: "right" });
    doc.text(
      (Number(item.unit_price) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      colUnitRight,
      y + 15,
      { align: "right" },
    );
    doc.text(pdfMoney(lineTotal, inv.currency), colAmtRight, y + 15, { align: "right" });

    y += rowHeight;
  });

  // Optional Subtotal / Discount / Tax lines when applicable
  const totals = totalsOf(inv);
  if (totals.discount > 0 || inv.tax_rate > 0) {
    if (y + 52 > pageHeight - 115) {
      doc.addPage();
      drawPdfBackground(doc, style, pageWidth, pageHeight, margin);
      y = 48;
    }
    const boxW = 196;
    const boxX = pageWidth - margin - boxW;
    const extraRows: { label: string; value: string }[] = [
      { label: "Subtotal", value: pdfMoney(totals.subtotal, inv.currency) },
    ];
    if (totals.discount > 0) {
      extraRows.push({ label: "Discount", value: `- ${pdfMoney(totals.discount, inv.currency)}` });
    }
    if (inv.tax_rate > 0) {
      extraRows.push({ label: `Tax (${inv.tax_rate}%)`, value: pdfMoney(totals.tax, inv.currency) });
    }
    doc.setFont(font, "normal");
    doc.setFontSize(9);
    extraRows.forEach((r) => {
      doc.setDrawColor(bdR, bdG, bdB);
      doc.rect(boxX, y, boxW, 20, "S");
      doc.setTextColor(71, 85, 105);
      doc.text(r.label, boxX + 10, y + 13.5);
      doc.setTextColor(17, 24, 39);
      doc.text(r.value, colAmtRight, y + 13.5, { align: "right" });
      y += 20;
    });
  }

  // Attached bottom-right Total box
  const totalBoxW = 196;
  const totalBoxX = pageWidth - margin - totalBoxW;
  doc.setFillColor(acR, acG, acB);
  doc.roundedRect(totalBoxX, y, totalBoxW, 26, 4, 4, "F");
  doc.rect(totalBoxX, y, totalBoxW, 8, "F");
  doc.setFont(font, "bold");
  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  doc.text("Total", totalBoxX + 10, y + 17);
  doc.text(pdfMoney(totals.total, inv.currency), colAmtRight, y + 17, { align: "right" });

  // 6. Payment Communication + Total amount in words
  y += 42;
  if (y > pageHeight - 95) {
    doc.addPage();
    drawPdfBackground(doc, style, pageWidth, pageHeight, margin);
    y = 48;
  }

  doc.setFont(font, "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(17, 24, 39);
  doc.text(`Payment Communication: ${inv.id}`, margin, y);

  if (inv.project_context && inv.project_context.trim() && inv.project_context.trim() !== "Untitled edit") {
    doc.setFont(font, "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    const ctxLines = doc.splitTextToSize(inv.project_context.trim(), 240) as string[];
    ctxLines.slice(0, 2).forEach((line, idx) => {
      doc.text(line, margin, y + 13 + idx * 11);
    });
  }

  doc.setFont(font, "bold");
  doc.setFontSize(9);
  doc.setTextColor(17, 24, 39);
  doc.text("Total amount in words:", pageWidth - margin, y, { align: "right" });

  doc.setFont(font, "normal");
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  const wordLines = doc.splitTextToSize(amountToWords(totals.total, inv.currency), 240) as string[];
  wordLines.slice(0, 3).forEach((line, idx) => {
    doc.text(line, pageWidth - margin, y + 13 + idx * 11.5, { align: "right" });
  });

  // 7. Page Footer across all pages
  const totalPages = doc.getNumberOfPages();
  const leftFooter = sender.email || style.footerNote || "Thank you for your business.";
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const footerY = pageHeight - 54;
    doc.setFont(font, "normal");
    doc.setFontSize(9);
    doc.setTextColor(31, 41, 55);
    doc.text(leftFooter, margin, footerY);
    doc.setTextColor(100, 116, 139);
    doc.text(`Page ${p} / ${totalPages}`, pageWidth - margin, footerY, { align: "right" });
  }

  return doc;
}

export function downloadInvoicePdf(
  inv: Invoice,
  client?: Client,
  fallbackStyle?: InvoiceStyle,
  fallbackSender?: SenderDetails,
) {
  const doc = createInvoicePdf(inv, client, fallbackStyle, fallbackSender);
  doc.save(`${sanitizeFilename(inv.id)}.pdf`);
}
