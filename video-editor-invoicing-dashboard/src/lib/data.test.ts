import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_INVOICE_STYLE,
  SEED_CLIENTS,
  convertDraftToFinalInvoice,
  hexToRgb,
  itemsSummary,
  money,
  nextDraftId,
  nextInvoiceId,
  normalizeInvoiceStyle,
  seedInvoices,
  subtotalOf,
  totalsOf,
  type Invoice,
} from "./data";
import {
  buildClientExportRows,
  buildClientsCsv,
  buildClientsExcelXml,
  createInvoicePdf,
  escapeCsvField,
  sanitizeFilename,
  sanitizeSpreadsheetCell,
} from "./exporters";
import { validateWebhookUrl } from "./store";

test("subtotalOf and totalsOf calculate invoice totals with discount and tax", () => {
  const items = [
    { id: "1", description: "YouTube Long-Form Edit", quantity: 2, unit_price: 250, preset_id: "svc_yt" },
    { id: "2", description: "Reels", quantity: 4, unit_price: 50, preset_id: "svc_reel" },
  ];
  assert.equal(subtotalOf(items), 700);

  const totals = totalsOf({ line_items: items, discount: 100, tax_rate: 10 });
  assert.equal(totals.subtotal, 700);
  assert.equal(totals.discount, 100);
  assert.equal(totals.tax, 60);
  assert.equal(totals.total, 660);
});

test("totalsOf clamps discount to subtotal when discount exceeds subtotal", () => {
  const items = [{ id: "1", description: "Thumbnail", quantity: 1, unit_price: 30 }];
  const totals = totalsOf({ line_items: items, discount: 50, tax_rate: 20 });
  assert.equal(totals.discount, 30);
  assert.equal(totals.tax, 0);
  assert.equal(totals.total, 0);
});

test("money formats currencies properly", () => {
  assert.equal(money(250, "USD"), "$250.00");
  assert.equal(money(100, "EUR"), "€100.00");
});

test("itemsSummary and nextInvoiceId generate expected strings", () => {
  const invoices = seedInvoices();
  assert.equal(invoices.length, 9);
  assert.match(nextInvoiceId(invoices), /^INV-\d{4}-0043$/);
  assert.equal(SEED_CLIENTS.length, 5);
  const summary = itemsSummary(invoices[0].line_items);
  assert.ok(summary.includes("YT Edit"));
});

test("sanitizeSpreadsheetCell prevents CSV and Excel formula injection", () => {
  assert.equal(sanitizeSpreadsheetCell("=cmd|' /C calc'!A0"), "'=cmd|' /C calc'!A0");
  assert.equal(sanitizeSpreadsheetCell("+SUM(A1:A2)"), "'+SUM(A1:A2)");
  assert.equal(sanitizeSpreadsheetCell("-10+20"), "'-10+20");
  assert.equal(sanitizeSpreadsheetCell("@IMPORTXML()"), "'@IMPORTXML()");
  assert.equal(sanitizeSpreadsheetCell("Rivera Media, LLC"), "Rivera Media, LLC");
  assert.equal(escapeCsvField("Rivera Media, LLC"), '"Rivera Media, LLC"');
  assert.equal(sanitizeFilename("../../etc/passwd"), "etc_passwd");
});

test("buildClientsCsv and buildClientsExcelXml export client records, contact details, and billing totals", () => {
  const invoices = seedInvoices();
  const csv = buildClientsCsv(SEED_CLIENTS, invoices);
  assert.ok(
    csv.includes(
      "Client ID,Name,Company,Email-ID,Mobile Number,Address,Currency,Tax Rate (%),Invoices,Total Billed,Paid Amount,Outstanding Amount",
    ),
  );
  assert.ok(csv.includes("Alex Rivera"));
  assert.ok(csv.includes("Rivera Media LLC"));
  assert.ok(csv.includes("'+1 (310) 555-0148"));
  assert.ok(csv.includes("742 Sunset Blvd, Suite 400, Los Angeles, CA 90028"));

  const xml = buildClientsExcelXml(SEED_CLIENTS, invoices);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(xml.includes('<Worksheet ss:Name="Clients">'));
  assert.ok(xml.includes("Beck &amp; Co Studio"));
  assert.ok(xml.includes("&apos;+34 911 23 45 89"));
});

test("draft invoice ID generation, conversion to final invoice, and export exclusion", () => {
  const invoices = seedInvoices();
  const draftId = nextDraftId(invoices);
  assert.match(draftId, /^DRF-\d{4}-0001$/);

  const draft: Invoice = {
    ...invoices[0],
    id: draftId,
    status: "draft",
    project_context: "Season 2 Trailer Draft",
    style: { ...DEFAULT_INVOICE_STYLE, accentColor: "#059669" },
  };

  // Draft should not inflate client export totals or nextInvoiceId
  const withDraft = [draft, ...invoices];
  assert.match(nextInvoiceId(withDraft), /^INV-\d{4}-0043$/);
  assert.match(nextDraftId(withDraft), /^DRF-\d{4}-0002$/);

  const baselineRow = buildClientExportRows(SEED_CLIENTS, invoices).find((r) => r.id === draft.client_id)!;
  const withDraftRow = buildClientExportRows(SEED_CLIENTS, withDraft).find((r) => r.id === draft.client_id)!;
  assert.equal(withDraftRow.invoice_count, baselineRow.invoice_count);
  assert.equal(withDraftRow.total_billed, baselineRow.total_billed);

  // Convert draft to final invoice
  const converted = convertDraftToFinalInvoice(draft, withDraft);
  assert.match(converted.id, /^INV-\d{4}-0043$/);
  assert.equal(converted.status, "sent");
  assert.equal(converted.project_context, "Season 2 Trailer Draft");
  assert.equal(converted.style?.accentColor, "#059669");
});

test("normalizeInvoiceStyle and hexToRgb sanitize colors, logo URLs, and bounds", () => {
  assert.deepEqual(hexToRgb("#2563EB"), [37, 99, 235]);
  assert.deepEqual(hexToRgb("not-a-color"), [17, 17, 17]);

  const validPng =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

  const cleaned = normalizeInvoiceStyle({
    accentColor: "#059669",
    paperColor: "invalid",
    logoDataUrl: validPng,
    logoOpacity: 0.99,
    logoSize: 150,
    fontStyle: "serif",
    logoPosition: "top-right",
  });
  assert.equal(cleaned.accentColor, "#059669");
  assert.equal(cleaned.paperColor, "#FFFFFF");
  assert.equal(cleaned.logoDataUrl, validPng);
  assert.equal(cleaned.logoOpacity, 0.45);
  assert.equal(cleaned.logoSize, 85);
  assert.equal(cleaned.fontStyle, "serif");
  assert.equal(cleaned.logoPosition, "top-right");

  const unsafe = normalizeInvoiceStyle({
    logoDataUrl: "javascript:alert(1)",
  });
  assert.equal(unsafe.logoDataUrl, null);
});

test("createInvoicePdf generates a valid PDF document with custom style and background logo", () => {
  const invoices = seedInvoices();
  const validPng =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const customized: Invoice = {
    ...invoices[0],
    style: {
      ...DEFAULT_INVOICE_STYLE,
      accentColor: "#2563EB",
      paperColor: "#FAF9F6",
      brandName: "MAYA CUT STUDIO",
      footerNote: "Payment via wire or Stripe.",
      fontStyle: "serif",
      logoDataUrl: validPng,
      logoOpacity: 0.14,
      logoSize: 48,
      logoPosition: "center",
    },
  };
  const doc = createInvoicePdf(customized, SEED_CLIENTS[0]);
  const output = doc.output();
  assert.ok(output.startsWith("%PDF-"));
  assert.ok(output.length > 600);
});

test("validateWebhookUrl blocks unsafe schemes and private/metadata hosts", () => {
  assert.equal(validateWebhookUrl("/v1/invoice/create").valid, true);
  assert.equal(validateWebhookUrl("https://hooks.example.com/webhook/invoice").valid, true);
  assert.equal(validateWebhookUrl("javascript:alert(1)").valid, false);
  assert.equal(validateWebhookUrl("http://127.0.0.1:8080/hook").valid, false);
  assert.equal(validateWebhookUrl("http://localhost:5678/webhook").valid, false);
  assert.equal(validateWebhookUrl("http://169.254.169.254/latest/meta-data").valid, false);
  assert.equal(validateWebhookUrl("http://192.168.1.10/webhook").valid, false);
});
