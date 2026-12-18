import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_INVOICE_STYLE,
  DEFAULT_NOTE,
  DEFAULT_SENDER_DETAILS,
  SEED_CLIENTS,
  addDaysToDateInput,
  amountToWords,
  cloneInvoiceAsNewDraftTemplate,
  convertCurrency,
  convertDraftToFinalInvoice,
  currencySymbol,
  dateInputToIso,
  diffDaysBetweenDateInputs,
  fmtDate,
  formatSlashDate,
  hasCustomSenderData,
  hexToRgb,
  isDateInRange,
  itemsSummary,
  money,
  nextDraftId,
  nextInvoiceId,
  normalizeInvoiceStyle,
  normalizeSenderDetails,
  seedInvoices,
  stripLegacySeedClients,
  stripLegacySeedInvoices,
  stripLegacySeedNote,
  subtotalOf,
  toDateInputValue,
  totalsOf,
  type Client,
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
import { buildPayload, dispatchInvoice, formatWebhookErrorDetail, validateWebhookUrl } from "./store";

const TEST_CLIENTS: Client[] = [
  {
    id: "cli_test_1",
    name: "Sample Client One",
    email: "client1@example.com",
    phone: "+1 (555) 010-1001",
    address: "100 Main St, Suite 10, Austin, TX 78701",
    company: "Studio One LLC",
    currency: "USD",
    tax_rate: 0,
  },
  {
    id: "cli_test_2",
    name: "Sample Client Two",
    email: "client2@example.com",
    phone: "+44 20 7946 0000",
    address: "10 High St, London",
    company: "Reel & Frame Ltd",
    currency: "GBP",
    tax_rate: 20,
  },
];

function makeTestInvoice(overrides?: Partial<Invoice>): Invoice {
  return {
    id: "INV-2026-0001",
    client_id: TEST_CLIENTS[0].id,
    project_context: "Channel editing package",
    currency: "USD",
    tax_rate: 0,
    discount: 50,
    due_days: 7,
    created_at: "2026-11-01T10:00:00.000Z",
    due_date: "2026-11-08T10:00:00.000Z",
    status: "sent",
    turnaround_days: 0,
    idempotency_key: "test-idem-001",
    billing_email: TEST_CLIENTS[0].email,
    billing_phone: TEST_CLIENTS[0].phone,
    billing_address: TEST_CLIENTS[0].address,
    line_items: [
      { id: "li_1", description: "YouTube Long-Form Edit (15 min)", quantity: 2, unit_price: 250, preset_id: "svc_yt" },
      { id: "li_2", description: "Instagram Reels / Shorts (60s)", quantity: 4, unit_price: 50, preset_id: "svc_reel" },
    ],
    ...overrides,
  };
}

test("default app data contains zero dummy clients, invoices, or notes", () => {
  assert.equal(SEED_CLIENTS.length, 0);
  assert.equal(seedInvoices().length, 0);
  assert.equal(DEFAULT_NOTE, "");
  assert.match(nextInvoiceId([]), /^INV-\d{4}-0001$/);
  assert.match(nextDraftId([]), /^DRF-\d{4}-0001$/);
});

test("legacy seed cleanup helpers strip old dummy data while preserving user records", () => {
  const mixedClients: Client[] = [
    { ...TEST_CLIENTS[0], id: "cli_001" },
    { ...TEST_CLIENTS[1], id: "cli_001_user" },
  ];
  const cleanedClients = stripLegacySeedClients(mixedClients);
  assert.equal(cleanedClients.length, 1);
  assert.equal(cleanedClients[0].id, "cli_001_user");

  const mixedInvoices: Invoice[] = [
    makeTestInvoice({ id: "INV-2026-0042", idempotency_key: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d0" }),
    makeTestInvoice({ id: "INV-2026-0042", idempotency_key: "user-real-invoice-key" }),
    makeTestInvoice({ id: "INV-2026-0001", idempotency_key: "user-first-invoice" }),
  ];
  const cleanedInvoices = stripLegacySeedInvoices(mixedInvoices);
  assert.equal(cleanedInvoices.length, 2);
  assert.equal(cleanedInvoices[0].idempotency_key, "user-real-invoice-key");

  assert.equal(stripLegacySeedNote("Follow up with Priya on ep.3 PO"), "");
  assert.equal(stripLegacySeedNote("Call Ravi's client on Friday"), "Call Ravi's client on Friday");
});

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
  const invoices = [makeTestInvoice()];
  assert.match(nextInvoiceId(invoices), /^INV-\d{4}-0002$/);
  const summary = itemsSummary(invoices[0].line_items);
  assert.ok(summary.includes("YT Edit"));
});

test("sanitizeSpreadsheetCell prevents CSV and Excel formula injection", () => {
  assert.equal(sanitizeSpreadsheetCell("=cmd|' /C calc'!A0"), "'=cmd|' /C calc'!A0");
  assert.equal(sanitizeSpreadsheetCell("+SUM(A1:A2)"), "'+SUM(A1:A2)");
  assert.equal(sanitizeSpreadsheetCell("-10+20"), "'-10+20");
  assert.equal(sanitizeSpreadsheetCell("@IMPORTXML()"), "'@IMPORTXML()");
  assert.equal(sanitizeSpreadsheetCell("Studio One, LLC"), "Studio One, LLC");
  assert.equal(escapeCsvField("Studio One, LLC"), '"Studio One, LLC"');
  assert.equal(sanitizeFilename("../../etc/passwd"), "etc_passwd");
});

test("buildClientsCsv and buildClientsExcelXml export client records, contact details, and billing totals", () => {
  const invoices = [makeTestInvoice()];
  const csv = buildClientsCsv(TEST_CLIENTS, invoices);
  assert.ok(
    csv.includes(
      "Client ID,Name,Company,Email-ID,Mobile Number,Address,Currency,Tax Rate (%),Invoices,Total Billed,Paid Amount,Outstanding Amount",
    ),
  );
  assert.ok(csv.includes("Sample Client One"));
  assert.ok(csv.includes("Studio One LLC"));
  assert.ok(csv.includes("'+1 (555) 010-1001"));
  assert.ok(csv.includes("100 Main St, Suite 10, Austin, TX 78701"));

  const xml = buildClientsExcelXml(TEST_CLIENTS, invoices);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(xml.includes('<Worksheet ss:Name="Clients">'));
  assert.ok(xml.includes("Reel &amp; Frame Ltd"));
  assert.ok(xml.includes("&apos;+44 20 7946 0000"));
});

test("draft invoice ID generation, conversion to final invoice, and export exclusion", () => {
  const invoices = [makeTestInvoice()];
  const draftId = nextDraftId(invoices);
  assert.match(draftId, /^DRF-\d{4}-0001$/);

  const draft: Invoice = {
    ...invoices[0],
    id: draftId,
    status: "draft",
    project_context: "Season 2 Trailer Draft",
    style: { ...DEFAULT_INVOICE_STYLE, accentColor: "#059669" },
  };

  const withDraft = [draft, ...invoices];
  assert.match(nextInvoiceId(withDraft), /^INV-\d{4}-0002$/);
  assert.match(nextDraftId(withDraft), /^DRF-\d{4}-0002$/);

  const baselineRow = buildClientExportRows(TEST_CLIENTS, invoices).find((r) => r.id === draft.client_id)!;
  const withDraftRow = buildClientExportRows(TEST_CLIENTS, withDraft).find((r) => r.id === draft.client_id)!;
  assert.equal(withDraftRow.invoice_count, baselineRow.invoice_count);
  assert.equal(withDraftRow.total_billed, baselineRow.total_billed);

  const converted = convertDraftToFinalInvoice(draft, withDraft);
  assert.match(converted.id, /^INV-\d{4}-0002$/);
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
  const validPng =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const customized: Invoice = makeTestInvoice({
    style: {
      ...DEFAULT_INVOICE_STYLE,
      accentColor: "#2563EB",
      paperColor: "#FAF9F6",
      brandName: "RAVI CUT STUDIO",
      footerNote: "Payment via wire or Stripe.",
      fontStyle: "serif",
      logoDataUrl: validPng,
      logoOpacity: 0.14,
      logoSize: 48,
      logoPosition: "center",
    },
  });
  const doc = createInvoicePdf(customized, TEST_CLIENTS[0]);
  const output = doc.output();
  assert.ok(output.startsWith("%PDF-"));
  assert.ok(output.length > 600);
});

test("validateWebhookUrl allows public and local n8n hosts while blocking relative paths, unsafe schemes, and metadata hosts", () => {
  assert.equal(validateWebhookUrl("/v1/invoice/create").valid, false);
  assert.equal(validateWebhookUrl("").valid, false);
  assert.equal(validateWebhookUrl("https://hooks.example.com/webhook/v1/invoice/create").valid, true);
  assert.equal(validateWebhookUrl("http://localhost:5678/webhook/v1/invoice/create").valid, true);
  assert.equal(validateWebhookUrl("http://127.0.0.1:5678/webhook-test/v1/invoice/create").valid, true);
  assert.equal(validateWebhookUrl("http://192.168.1.10:5678/webhook/v1/invoice/create").valid, true);
  assert.equal(validateWebhookUrl("javascript:alert(1)").valid, false);
  assert.equal(validateWebhookUrl("http://169.254.169.254/latest/meta-data").valid, false);
  assert.equal(validateWebhookUrl("http://metadata.google.internal/computeMetadata/v1").valid, false);
});

test("formatWebhookErrorDetail diagnoses Netlify HTML 404 and n8n JSON 404 responses cleanly", () => {
  const netlifyHtml =
    '<!DOCTYPE html> <html lang="en"> <head> <meta charset="utf-8" /> <!-- This site is hosted on Netlify. --> </head> <body>Page Not Found</body> </html>';
  const netlifyMsg = formatWebhookErrorDetail(404, netlifyHtml, "https://site.netlify.app/v1/invoice/create");
  assert.ok(!netlifyMsg.includes("<!DOCTYPE html>"));
  assert.ok(netlifyMsg.includes("404 HTML page"));
  assert.ok(netlifyMsg.includes("n8n Production Webhook URL"));

  const n8nJson = JSON.stringify({
    code: 404,
    message: 'The requested webhook "POST v1/invoice/create" is not registered.',
    hint: "The workflow must be active for a production URL to run successfully.",
  });
  const n8nMsg = formatWebhookErrorDetail(404, n8nJson, "https://my-n8n.app.n8n.cloud/webhook/v1/invoice/create");
  assert.ok(n8nMsg.includes("not registered"));
  assert.ok(n8nMsg.includes("workflow must be active"));
});

test("dispatchInvoice works in demo mode without a URL and blocks relative live URLs", async () => {
  const payload = buildPayload({
    idempotency_key: "test-key-1",
    client: TEST_CLIENTS[0],
    line_items: [{ id: "1", description: "Edit", quantity: 1, unit_price: 250 }],
    currency: "USD",
    tax_rate: 0,
    discount: 0,
    due_days: 7,
    project_context: "Test batch",
  });

  const demoRes = await dispatchInvoice(payload, { url: "", api_key: "", demo: true });
  assert.equal(demoRes.ok, true);

  const liveRelativeRes = await dispatchInvoice(payload, { url: "/v1/invoice/create", api_key: "", demo: false });
  assert.equal(liveRelativeRes.ok, false);
  assert.ok(liveRelativeRes.detail?.includes("Netlify"));
});

test("customized date helpers calculate, format, and filter ranges accurately without timezone drift", () => {
  assert.equal(toDateInputValue("2026-12-01T00:00:00.000Z"), "2026-12-01");
  assert.equal(fmtDate("2026-12-01T00:00:00.000Z"), "01 Dec 2026");
  assert.equal(addDaysToDateInput("2026-12-15", 10), "2026-12-25");
  assert.equal(diffDaysBetweenDateInputs("2026-12-15", "2026-12-25"), 10);
  assert.equal(diffDaysBetweenDateInputs("2026-12-25", "2026-12-15"), 0);
  assert.equal(dateInputToIso("2026-12-25"), "2026-12-25T00:00:00.000Z");

  assert.equal(isDateInRange("2026-12-18T14:00:00.000Z", "2026-12-01", "2026-12-31"), true);
  assert.equal(isDateInRange("2026-11-30T14:00:00.000Z", "2026-12-01", "2026-12-31"), false);
  assert.equal(isDateInRange("2027-01-01T00:00:00.000Z", "2026-12-01", "2026-12-31"), false);
});

test("INR currency conversion, symbol lookup, and en-IN formatting work accurately", () => {
  assert.equal(currencySymbol("INR"), "₹");
  assert.equal(money(100000, "INR"), "₹1,00,000.00");
  assert.equal(convertCurrency(5000, "INR", "INR"), 5000);
  assert.equal(convertCurrency(100, "USD", "INR"), 8400);
});

test("cloneInvoiceAsNewDraftTemplate and buildPayload preserve custom dates and items cleanly", () => {
  const original = makeTestInvoice({ currency: "INR", due_days: 20 });
  const cloned = cloneInvoiceAsNewDraftTemplate(original, "idem-clone-1", new Date("2026-12-18T00:00:00.000Z"));
  assert.equal(cloned.id, "");
  assert.equal(cloned.idempotency_key, "idem-clone-1");
  assert.equal(toDateInputValue(cloned.created_at), "2026-12-18");
  assert.equal(toDateInputValue(cloned.due_date), "2027-01-07");
  assert.equal(cloned.line_items.length, original.line_items.length);

  const payload = buildPayload({
    idempotency_key: "idem-custom-dates",
    invoice_number: "INV-2026-0099",
    client: TEST_CLIENTS[0],
    line_items: original.line_items,
    currency: "INR",
    tax_rate: 18,
    discount: 0,
    due_days: 12,
    issue_date: "2026-12-10",
    due_date: "2026-12-22",
    project_context: "Custom dates batch",
  });
  assert.equal(payload.invoice_number, "INV-2026-0099");
  assert.equal(payload.invoice_meta.issue_date, "2026-12-10");
  assert.equal(payload.invoice_meta.due_date, "2026-12-22");
});

test("Aivora AI legal docs include Privacy Policy, Terms of Service, 10-day trial commercial terms, and zero bracket placeholders", async () => {
  const { LEGAL_DOCS, legalHashFor, parseLegalHash } = await import("./legalDocs");

  assert.equal(legalHashFor("privacy"), "#/privacy-policy");
  assert.equal(legalHashFor("terms"), "#/terms-of-service");
  assert.equal(parseLegalHash("#/privacy-policy"), "privacy");
  assert.equal(parseLegalHash("#/terms-of-service"), "terms");
  assert.equal(parseLegalHash("#/unknown"), null);

  for (const key of ["privacy", "terms"] as const) {
    const doc = LEGAL_DOCS[key];
    const serialized = JSON.stringify(doc);
    assert.equal(doc.agencyName, "Aivora AI");
    assert.equal(doc.effectiveDate, "18 December 2026");
    assert.equal(serialized.includes("[Full Legal Name"), false);
    assert.equal(serialized.includes("[Business Email Address]"), false);
    assert.equal(serialized.includes("[Website URL]"), false);
  }

  const termsText = JSON.stringify(LEGAL_DOCS.terms).toLowerCase();
  assert.ok(termsText.includes("10-day"));
  assert.ok(termsText.includes("setup charge"));
  assert.ok(termsText.includes("monthly maintenance"));
});

test("amountToWords, formatSlashDate, and normalizeSenderDetails match Proforma Invoice structure", () => {
  assert.equal(amountToWords(36050, "INR"), "Thirty-Six Thousand And Fifty Rupees");
  assert.equal(amountToWords(150000, "INR"), "One Lakh Fifty Thousand Rupees");
  assert.equal(amountToWords(1250.5, "USD"), "One Thousand Two Hundred And Fifty Dollars And Fifty Cents");
  assert.equal(amountToWords(0, "INR"), "Zero Rupees");
  assert.equal(formatSlashDate("2026-10-31T00:00:00.000Z"), "31/10/2026");

  const sender = normalizeSenderDetails({
    name: "  Ravi Rathod ",
    email: " digiunites09@gmail.com ",
    phone: " +91 98765 43210 ",
    address: " Surat, Gujarat - 395010, India ",
    accountHolderName: " Ravi Ramjibhai Rathod ",
    accountNumber: " 91630100017975 ",
    ifscCode: " barb0dbpuna ",
    bankName: " Bank of Baroda Branch Punagam Surat ",
    invoiceTitle: "",
  });
  assert.equal(sender.name, "Ravi Rathod");
  assert.equal(sender.email, "digiunites09@gmail.com");
  assert.equal(sender.ifscCode, "BARB0DBPUNA");
  assert.equal(sender.invoiceTitle, "Proforma Invoice");
  assert.equal(hasCustomSenderData(DEFAULT_SENDER_DETAILS), false);
  assert.equal(hasCustomSenderData(sender), true);

  const manyItems = Array.from({ length: 24 }, (_, idx) => ({
    id: `li_${idx}`,
    description: `Deliverable ${idx + 1}`,
    quantity: 1,
    unit_price: 550,
  }));
  const proformaPdf = createInvoicePdf(
    makeTestInvoice({ currency: "INR", line_items: manyItems, sender }),
    TEST_CLIENTS[0],
    { ...DEFAULT_INVOICE_STYLE, accentColor: "#0891B2" },
    sender,
  );
  assert.ok(proformaPdf.getNumberOfPages() >= 2);
  assert.ok(proformaPdf.output().startsWith("%PDF-"));
});

