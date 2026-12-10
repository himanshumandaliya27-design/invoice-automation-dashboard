import test from "node:test";
import assert from "node:assert/strict";
import {
  SEED_CLIENTS,
  itemsSummary,
  money,
  nextInvoiceId,
  seedInvoices,
  subtotalOf,
  totalsOf,
} from "./data";
import {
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

test("createInvoicePdf generates a valid PDF document for an invoice", () => {
  const invoices = seedInvoices();
  const doc = createInvoicePdf(invoices[0], SEED_CLIENTS[0]);
  const output = doc.output();
  assert.ok(output.startsWith("%PDF-"));
  assert.ok(output.length > 500);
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
