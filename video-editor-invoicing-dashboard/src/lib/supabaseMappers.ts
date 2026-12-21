import {
  DEFAULT_INVOICE_STYLE,
  hasCustomSenderData,
  normalizeInvoiceStyle,
  normalizeSenderDetails,
  totalsOf,
  type Client,
  type Currency,
  type Invoice,
  type InvoiceStyle,
  type LineItem,
  type Preset,
  type SenderDetails,
  type Status,
} from "./data";

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_CURRENCIES = new Set<Currency>(["USD", "INR", "EUR", "GBP"]);

export function normalizeSupabaseUrl(raw: string): string {
  const trimmed = (raw || "").trim().replace(/\/+$/, "");
  return trimmed.replace(/\/rest\/v1$/i, "");
}

export function sanitizeDocId(id: string, prefix: string): string {
  const cleaned = (id || "").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
  return VALID_ID_RE.test(cleaned) ? cleaned : `${prefix}_${Date.now()}`;
}

export function clampCurrency(value: unknown): Currency {
  const upper = typeof value === "string" ? value.trim().toUpperCase() : "";
  return VALID_CURRENCIES.has(upper as Currency) ? (upper as Currency) : "USD";
}

export function sanitizeStyleForDb(style?: Partial<InvoiceStyle> | null): InvoiceStyle {
  const normalized = normalizeInvoiceStyle(style);
  const logoDataUrl =
    normalized.logoDataUrl && normalized.logoDataUrl.length <= 200_000 ? normalized.logoDataUrl : null;
  return {
    ...normalized,
    logoDataUrl,
  };
}

export function sanitizeSenderForDb(sender?: Partial<SenderDetails> | null): SenderDetails {
  return normalizeSenderDetails(sender);
}

export function sanitizeLineItemsForDb(items: LineItem[]): LineItem[] {
  const valid = (Array.isArray(items) ? items : [])
    .slice(0, 50)
    .map((li, idx) => {
      const description = String(li?.description || "").trim().slice(0, 240) || "Editing deliverable";
      const quantity = Math.min(100_000, Math.max(0, Number(li?.quantity) || 0));
      const unit_price = Math.min(10_000_000, Math.max(0, Number(li?.unit_price) || 0));
      const cleanItem: LineItem = {
        id: sanitizeDocId(li?.id || `li_${idx}`, `li_${idx}`),
        description,
        quantity,
        unit_price,
      };
      if (li?.preset_id && VALID_ID_RE.test(li.preset_id)) {
        cleanItem.preset_id = li.preset_id;
      }
      return cleanItem;
    });

  if (valid.length === 0) {
    return [{ id: `li_${Date.now()}_0`, description: "Work in progress", quantity: 1, unit_price: 0 }];
  }
  return valid;
}

export function mapDbStatusToUi(raw: unknown): Status {
  const normalized = String(raw || "").trim().toLowerCase();
  if (normalized === "draft") return "draft";
  if (normalized === "paid") return "paid";
  if (normalized === "overdue" || normalized === "rejected") return "overdue";
  if (normalized === "pending" || normalized === "pending approval") return "pending";
  return "sent";
}

export function mapUiStatusToDb(status: Status): string {
  switch (status) {
    case "draft":
      return "Draft";
    case "pending":
      return "Pending Approval";
    case "paid":
      return "Paid";
    case "overdue":
      return "Overdue";
    case "sent":
    default:
      return "Sent";
  }
}

export function statusCandidatesForDb(status: Status): string[] {
  switch (status) {
    case "draft":
      return ["Draft", "draft"];
    case "pending":
      return ["Pending Approval", "pending", "Pending"];
    case "paid":
      return ["Paid", "paid"];
    case "overdue":
      return ["Overdue", "overdue"];
    case "sent":
    default:
      return ["Sent", "sent"];
  }
}

export function isStatusCheckViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string };
  return (
    String(e.code || "") === "23514" &&
    String(e.message || "").toLowerCase().includes("invoices_status_check")
  );
}

export function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function toIsoDateOnly(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    return value.slice(0, 10);
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  return d.toISOString().slice(0, 10);
}

export function computeDedupeHash(email: string, grandTotal: number, issueDate: string): string {
  const input = `${email.trim().toLowerCase()}|${round2(grandTotal).toFixed(2)}|${toIsoDateOnly(issueDate)}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `h_${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export interface DbInvoiceRow {
  invoice_id?: string;
  invoice_number: string;
  idempotency_key: string;
  dedupe_hash?: string | null;
  owner_id?: string | null;
  client_id?: string | null;
  client_name?: string | null;
  client_email?: string | null;
  client_phone?: string | null;
  client_address?: string | null;
  client_company?: string | null;
  project_context?: string | null;
  line_items?: unknown;
  currency?: string | null;
  subtotal?: number | string | null;
  discount?: number | string | null;
  tax_rate?: number | string | null;
  tax_amount?: number | string | null;
  grand_total?: number | string | null;
  issue_date?: string | null;
  due_date?: string | null;
  due_days?: number | null;
  paid_at?: string | null;
  turnaround_days?: number | null;
  status?: string | null;
  pdf_drive_url?: string | null;
  reminder_stage?: number | null;
  audit_log?: unknown;
  style?: Partial<InvoiceStyle> | null;
  sender_profile?: Partial<SenderDetails> | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export function mapInvoiceRowToUi(row: DbInvoiceRow): Invoice {
  const rawItems = Array.isArray(row.line_items) ? row.line_items : [];
  const line_items: LineItem[] = rawItems.map((item, idx) => {
    const rec = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    return {
      id: typeof rec.id === "string" && rec.id ? rec.id : `li_${idx}`,
      description: String(rec.description ?? "Editing deliverable"),
      quantity: Number(rec.quantity) || 0,
      unit_price: Number(rec.unit_price) || 0,
      preset_id: typeof rec.preset_id === "string" ? rec.preset_id : undefined,
    };
  });

  const issueIso = row.issue_date
    ? `${toIsoDateOnly(row.issue_date)}T00:00:00.000Z`
    : row.created_at || new Date().toISOString();
  const dueIso = row.due_date
    ? row.due_date.includes("T")
      ? `${toIsoDateOnly(row.due_date)}T00:00:00.000Z`
      : `${toIsoDateOnly(row.due_date)}T00:00:00.000Z`
    : issueIso;

  const computedDueDays =
    typeof row.due_days === "number" && Number.isFinite(row.due_days)
      ? row.due_days
      : Math.max(0, Math.round((Date.parse(dueIso) - Date.parse(`${toIsoDateOnly(issueIso)}T00:00:00.000Z`)) / 86_400_000));

  return {
    id: String(row.invoice_number || row.invoice_id || `INV-${Date.now()}`),
    invoice_id: typeof row.invoice_id === "string" && row.invoice_id ? row.invoice_id : undefined,
    pdf_drive_url:
      typeof row.pdf_drive_url === "string" && row.pdf_drive_url ? row.pdf_drive_url : undefined,
    client_id: String(row.client_id ?? ""),
    project_context: String(row.project_context ?? ""),
    currency: clampCurrency(row.currency),
    tax_rate: Number(row.tax_rate) || 0,
    discount: Number(row.discount) || 0,
    due_days: computedDueDays,
    created_at: issueIso,
    due_date: dueIso,
    paid_at: typeof row.paid_at === "string" && row.paid_at ? row.paid_at : undefined,
    status: mapDbStatusToUi(row.status),
    line_items,
    turnaround_days: Number(row.turnaround_days) || 0,
    idempotency_key: String(row.idempotency_key || row.invoice_number || ""),
    billing_email: typeof row.client_email === "string" && row.client_email ? row.client_email : undefined,
    billing_phone: typeof row.client_phone === "string" && row.client_phone ? row.client_phone : undefined,
    billing_address: typeof row.client_address === "string" && row.client_address ? row.client_address : undefined,
    style: row.style ? sanitizeStyleForDb(row.style) : undefined,
    sender:
      row.sender_profile && typeof row.sender_profile === "object" && hasCustomSenderData(row.sender_profile)
        ? sanitizeSenderForDb(row.sender_profile)
        : undefined,
  };
}

export function buildInvoiceRowForDb(
  ownerId: string,
  invoice: Invoice,
  client?: Client,
): Record<string, unknown> {
  const cleanItems = sanitizeLineItemsForDb(invoice.line_items);
  const tax_rate = Math.min(100, Math.max(0, Number(invoice.tax_rate) || 0));
  const rawDiscount = Math.min(10_000_000, Math.max(0, Number(invoice.discount) || 0));
  const t = totalsOf({ line_items: cleanItems, discount: rawDiscount, tax_rate });

  const email = (invoice.billing_email || client?.email || "").trim().slice(0, 160);
  const phone = (invoice.billing_phone || client?.phone || "").trim().slice(0, 60);
  const address = (invoice.billing_address || client?.address || "").trim().slice(0, 240);
  const issueDate = toIsoDateOnly(invoice.created_at);
  const dueDate = toIsoDateOnly(invoice.due_date);

  return {
    owner_id: ownerId,
    invoice_number: sanitizeDocId(invoice.id, "INV"),
    idempotency_key: sanitizeDocId(invoice.idempotency_key || invoice.id, "idem"),
    dedupe_hash: computeDedupeHash(email, t.total, issueDate),
    client_id: sanitizeDocId(invoice.client_id, "cli"),
    client_name: (client?.name || "Client").trim().slice(0, 120),
    client_email: email,
    client_phone: phone,
    client_address: address,
    client_company: (client?.company || "—").trim().slice(0, 120),
    project_context: (invoice.project_context || "").trim().slice(0, 240),
    line_items: cleanItems,
    currency: clampCurrency(invoice.currency),
    subtotal: round2(t.subtotal),
    discount: round2(t.discount),
    tax_rate,
    tax_amount: round2(t.tax),
    grand_total: round2(t.total),
    issue_date: issueDate,
    due_date: dueDate,
    due_days: Math.min(365, Math.max(0, Math.round(Number(invoice.due_days) || 0))),
    paid_at: invoice.paid_at ?? null,
    turnaround_days: Math.min(3650, Math.max(0, Math.round(Number(invoice.turnaround_days) || 0))),
    status: mapUiStatusToDb(invoice.status),
    reminder_stage: 0,
    audit_log: [
      {
        at: new Date().toISOString(),
        source: "web_dashboard",
        action: invoice.status === "draft" ? "draft_saved" : "invoice_created",
      },
    ],
    style: sanitizeStyleForDb(invoice.style ?? DEFAULT_INVOICE_STYLE),
    sender_profile: sanitizeSenderForDb(invoice.sender),
    updated_at: new Date().toISOString(),
  };
}

export function buildInvoiceUpdateForDb(
  ownerId: string,
  invoice: Invoice,
  client?: Client,
): Record<string, unknown> {
  const row = buildInvoiceRowForDb(ownerId, invoice, client);
  delete row.owner_id;
  delete row.invoice_number;
  delete row.idempotency_key;
  delete row.reminder_stage;
  row.audit_log = [
    {
      at: new Date().toISOString(),
      source: "web_dashboard",
      action: invoice.status === "draft" ? "draft_updated" : "invoice_updated",
    },
  ];
  return row;
}

export function mapClientRowToUi(raw: Record<string, unknown>): Client {
  return {
    id: String(raw.id ?? ""),
    name: String(raw.name ?? ""),
    email: String(raw.email ?? ""),
    phone: String(raw.phone ?? ""),
    address: String(raw.address ?? ""),
    company: String(raw.company ?? ""),
    currency: clampCurrency(raw.currency),
    tax_rate: Number(raw.tax_rate) || 0,
  };
}

export function mapPresetRowToUi(raw: Record<string, unknown>): Preset {
  return {
    id: String(raw.id ?? ""),
    name: String(raw.name ?? ""),
    unit_price: Number(raw.unit_price) || 0,
  };
}

export function isSchemaSetupError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string; status?: number };
  const code = String(e.code || "");
  const msg = String(e.message || "").toLowerCase();
  return (
    code === "42501" ||
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST205" ||
    code === "PGRST204" ||
    msg.includes("permission denied") ||
    msg.includes("could not find the table") ||
    msg.includes("does not exist") ||
    msg.includes("schema cache")
  );
}

export function formatAuthErrorMessage(err: unknown): {
  message: string;
  needsEmailConfirm: boolean;
  suggestForgotOrSignup: boolean;
} {
  const rawMsg =
    err && typeof err === "object" && "message" in err
      ? String((err as { message?: string }).message || "")
      : String(err || "");
  const lower = rawMsg.toLowerCase();

  if (lower.includes("invalid login credentials") || lower.includes("invalid_credentials")) {
    return {
      message:
        "Invalid email or password. Click the eye icon to verify your password, use 'Forgot password?' to reset it, or switch to 'Create Account' if you have not registered here yet.",
      needsEmailConfirm: false,
      suggestForgotOrSignup: true,
    };
  }

  if (lower.includes("email not confirmed")) {
    return {
      message:
        "Your email address is not confirmed yet. Check your inbox (and spam folder) for the verification link, or resend it below.",
      needsEmailConfirm: true,
      suggestForgotOrSignup: false,
    };
  }

  if (lower.includes("rate limit") || lower.includes("too many requests")) {
    return {
      message: "Too many login or email requests. Please wait a minute and try again.",
      needsEmailConfirm: false,
      suggestForgotOrSignup: false,
    };
  }

  return {
    message: rawMsg || "Authentication failed.",
    needsEmailConfirm: false,
    suggestForgotOrSignup: false,
  };
}

export function analyzeSignupResult(res: {
  session?: unknown;
  user?: { identities?: unknown[] | null } | null;
}): "signed_in" | "already_registered" | "confirmation_sent" {
  if (res.session) return "signed_in";
  if (Array.isArray(res.user?.identities) && res.user.identities.length === 0) {
    return "already_registered";
  }
  return "confirmation_sent";
}
