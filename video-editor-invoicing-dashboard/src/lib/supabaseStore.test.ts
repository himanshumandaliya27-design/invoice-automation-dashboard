import assert from "node:assert/strict";
import test from "node:test";
import {
  buildInvoiceRowForDb,
  buildInvoiceUpdateForDb,
  computeDedupeHash,
  isSchemaSetupError,
  mapDbStatusToUi,
  mapInvoiceRowToUi,
  mapUiStatusToDb,
  normalizeSupabaseUrl,
  sanitizeStyleForDb,
} from "./supabaseMappers";

test("normalizeSupabaseUrl strips trailing slashes and /rest/v1 suffix", () => {
  assert.equal(
    normalizeSupabaseUrl("https://mkpkvbhwyitgizljkgfr.supabase.co/rest/v1/"),
    "https://mkpkvbhwyitgizljkgfr.supabase.co",
  );
  assert.equal(
    normalizeSupabaseUrl("  https://mkpkvbhwyitgizljkgfr.supabase.co/  "),
    "https://mkpkvbhwyitgizljkgfr.supabase.co",
  );
});

test("status mapping bridges n8n Title Case statuses and dashboard lowercase statuses", () => {
  assert.equal(mapDbStatusToUi("Draft"), "draft");
  assert.equal(mapDbStatusToUi("Pending Approval"), "pending");
  assert.equal(mapDbStatusToUi("Sent"), "sent");
  assert.equal(mapDbStatusToUi("Paid"), "paid");
  assert.equal(mapDbStatusToUi("Overdue"), "overdue");
  assert.equal(mapDbStatusToUi("Rejected"), "overdue");

  assert.equal(mapUiStatusToDb("draft"), "Draft");
  assert.equal(mapUiStatusToDb("pending"), "Pending Approval");
  assert.equal(mapUiStatusToDb("sent"), "Sent");
  assert.equal(mapUiStatusToDb("paid"), "Paid");
  assert.equal(mapUiStatusToDb("overdue"), "Overdue");
});

test("buildInvoiceRowForDb populates all n8n invoices columns deterministically", () => {
  const row = buildInvoiceRowForDb(
    "user-uuid-1",
    {
      id: "INV-2026-0001",
      client_id: "cli_001",
      project_context: "YouTube editing batch",
      currency: "USD",
      tax_rate: 10,
      discount: 50,
      due_days: 7,
      created_at: "2026-12-15T09:00:00.000Z",
      due_date: "2026-12-22T09:00:00.000Z",
      status: "sent",
      line_items: [{ id: "li_1", description: "Long-Form Edit", quantity: 2, unit_price: 250 }],
      turnaround_days: 0,
      idempotency_key: "idem-001",
      billing_email: "client@example.com",
      billing_phone: "+1 555 0100",
      billing_address: "123 Studio Way",
    },
    {
      id: "cli_001",
      name: "Alex",
      company: "Studio Co",
      email: "client@example.com",
      phone: "+1 555 0100",
      address: "123 Studio Way",
      currency: "USD",
      tax_rate: 10,
    },
  );

  assert.equal(row.invoice_number, "INV-2026-0001");
  assert.equal(row.status, "Sent");
  assert.equal(row.subtotal, 500);
  assert.equal(row.discount, 50);
  assert.equal(row.tax_amount, 45);
  assert.equal(row.grand_total, 495);
  assert.equal(row.issue_date, "2026-12-15");
  assert.equal(row.due_date, "2026-12-22");
  assert.equal(row.reminder_stage, 0);
  assert.equal(row.dedupe_hash, computeDedupeHash("client@example.com", 495, "2026-12-15"));
});

test("mapInvoiceRowToUi cleanly imports rows written directly by n8n workflow", () => {
  const ui = mapInvoiceRowToUi({
    invoice_id: "uuid-999",
    invoice_number: "INV-2026-0007",
    idempotency_key: "idem-n8n-7",
    client_id: "cli_007",
    client_email: "creator@studio.io",
    project_context: "Reels package",
    currency: "INR",
    tax_rate: 18,
    discount: 0,
    issue_date: "2026-12-10",
    due_date: "2026-12-17",
    status: "Pending Approval",
    line_items: [{ description: "Reels Edit", quantity: 3, unit_price: 1000 }],
  });

  assert.equal(ui.id, "INV-2026-0007");
  assert.equal(ui.status, "pending");
  assert.equal(ui.currency, "INR");
  assert.equal(ui.due_days, 7);
  assert.equal(ui.billing_email, "creator@studio.io");
  assert.equal(ui.line_items.length, 1);
});

test("sanitizeStyleForDb rejects oversized or unsafe logo payloads and isSchemaSetupError catches 42501/PGRST205", () => {
  const safe = sanitizeStyleForDb({
    accentColor: "#2563EB",
    logoDataUrl: "javascript:alert(1)",
  });
  assert.equal(safe.logoDataUrl, null);
  assert.equal(safe.accentColor, "#2563EB");

  assert.equal(isSchemaSetupError({ code: "42501", message: "permission denied for table invoices" }), true);
  assert.equal(isSchemaSetupError({ code: "PGRST205", message: "Could not find the table 'public.clients'" }), true);
  assert.equal(isSchemaSetupError({ code: "23505", message: "duplicate key value violates unique constraint" }), false);
});

test("statusCandidatesForDb and isStatusCheckViolation support Title Case and lowercase DB constraints", async () => {
  const { statusCandidatesForDb, isStatusCheckViolation } = await import("./supabaseMappers");
  assert.deepEqual(statusCandidatesForDb("sent"), ["Sent", "sent"]);
  assert.deepEqual(statusCandidatesForDb("draft"), ["Draft", "draft"]);
  assert.deepEqual(statusCandidatesForDb("pending"), ["Pending Approval", "pending", "Pending"]);
  assert.equal(
    isStatusCheckViolation({
      code: "23514",
      message: 'new row for relation "invoices" violates check constraint "invoices_status_check"',
    }),
    true,
  );
  assert.equal(isStatusCheckViolation({ code: "23505", message: "duplicate key" }), false);
});

test("mapInvoiceRowToUi honors custom issue_date over created_at and buildInvoiceUpdateForDb omits immutable keys", () => {
  const ui = mapInvoiceRowToUi({
    invoice_number: "INV-2026-0010",
    idempotency_key: "idem-010",
    client_id: "cli_010",
    currency: "INR",
    issue_date: "2026-11-15",
    due_date: "2026-12-05",
    created_at: "2026-12-18T10:00:00.000Z",
    status: "Sent",
    line_items: [{ description: "Reel", quantity: 2, unit_price: 2500 }],
  });

  assert.equal(ui.created_at, "2026-11-15T00:00:00.000Z");
  assert.equal(ui.due_date, "2026-12-05T00:00:00.000Z");
  assert.equal(ui.due_days, 20);

  const patch = buildInvoiceUpdateForDb("user-1", ui);
  assert.equal("owner_id" in patch, false);
  assert.equal("invoice_number" in patch, false);
  assert.equal("idempotency_key" in patch, false);
  assert.equal(patch.issue_date, "2026-11-15");
  assert.equal(patch.due_date, "2026-12-05");
  assert.equal(patch.grand_total, 5000);
});

test("formatAuthErrorMessage provides clear troubleshooting for invalid credentials and unconfirmed emails", async () => {
  const { formatAuthErrorMessage } = await import("./supabaseMappers");

  const invalid = formatAuthErrorMessage(new Error("Invalid login credentials"));
  assert.equal(invalid.suggestForgotOrSignup, true);
  assert.equal(invalid.needsEmailConfirm, false);
  assert.ok(invalid.message.includes("Forgot password?"));
  assert.ok(invalid.message.includes("Create Account"));

  const unconfirmed = formatAuthErrorMessage({ message: "Email not confirmed" });
  assert.equal(unconfirmed.needsEmailConfirm, true);
  assert.equal(unconfirmed.suggestForgotOrSignup, false);
  assert.ok(unconfirmed.message.includes("confirmed"));

  const generic = formatAuthErrorMessage(new Error("Network error"));
  assert.equal(generic.message, "Network error");
  assert.equal(generic.needsEmailConfirm, false);
  assert.equal(generic.suggestForgotOrSignup, false);
});

test("analyzeSignupResult distinguishes active session, silent existing account, and pending confirmation", async () => {
  const { analyzeSignupResult } = await import("./supabaseMappers");

  assert.equal(analyzeSignupResult({ session: { access_token: "tok" }, user: { identities: [] } }), "signed_in");
  assert.equal(analyzeSignupResult({ session: null, user: { identities: [] } }), "already_registered");
  assert.equal(analyzeSignupResult({ session: null, user: { identities: [{ id: "id_1" }] } }), "confirmation_sent");
});

test("buildInvoiceRowForDb and mapInvoiceRowToUi round-trip sender_profile user & bank details", () => {
  const row = buildInvoiceRowForDb("user-1", {
    id: "INV-2026-0021",
    client_id: "cli_001",
    project_context: "Monthly retainer",
    currency: "INR",
    tax_rate: 0,
    discount: 0,
    due_days: 5,
    created_at: "2026-10-31T00:00:00.000Z",
    due_date: "2026-11-05T00:00:00.000Z",
    status: "sent",
    line_items: [{ id: "li_1", description: "Val Reel", quantity: 1, unit_price: 550 }],
    turnaround_days: 0,
    idempotency_key: "idem-21",
    sender: {
      name: "Ravi Rathod",
      email: "digiunites09@gmail.com",
      phone: "+91 9876543210",
      address: "Surat, Gujarat - 395010, India",
      invoiceTitle: "Proforma Invoice",
      accountHolderName: "Ravi Ramjibhai Rathod",
      accountNumber: "91630100017975",
      ifscCode: "BARB0DBPUNA",
      bankName: "Bank of Baroda Branch Punagam Surat",
    },
  });

  const savedSender = row.sender_profile as Record<string, string>;
  assert.equal(savedSender.name, "Ravi Rathod");
  assert.equal(savedSender.accountNumber, "91630100017975");
  assert.equal(savedSender.ifscCode, "BARB0DBPUNA");

  const restored = mapInvoiceRowToUi({
    invoice_number: "INV-2026-0021",
    idempotency_key: "idem-21",
    client_id: "cli_001",
    currency: "INR",
    status: "Sent",
    line_items: [{ id: "li_1", description: "Val Reel", quantity: 1, unit_price: 550 }],
    sender_profile: savedSender,
  });

  assert.equal(restored.sender?.name, "Ravi Rathod");
  assert.equal(restored.sender?.email, "digiunites09@gmail.com");
  assert.equal(restored.sender?.bankName, "Bank of Baroda Branch Punagam Surat");

  const updatePatch = buildInvoiceUpdateForDb("user-1", restored);
  assert.equal((updatePatch.sender_profile as Record<string, string>).accountHolderName, "Ravi Ramjibhai Rathod");
});


