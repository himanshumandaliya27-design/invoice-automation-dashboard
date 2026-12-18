export type Currency = "USD" | "INR" | "EUR" | "GBP";
export type Status = "draft" | "sent" | "pending" | "paid" | "overdue";
export type InvoiceLogoPosition = "center" | "top-right" | "top-left" | "bottom-right";
export type InvoiceFontStyle = "sans" | "serif" | "mono";

export interface InvoiceStyle {
  accentColor: string;
  paperColor: string;
  brandName: string;
  brandTagline: string;
  footerNote: string;
  fontStyle: InvoiceFontStyle;
  logoDataUrl: string | null;
  logoOpacity: number;
  logoSize: number;
  logoPosition: InvoiceLogoPosition;
}

export const DEFAULT_INVOICE_STYLE: InvoiceStyle = {
  accentColor: "#111111",
  paperColor: "#FFFFFF",
  brandName: "CUT/ROOM",
  brandTagline: "Post-production · editing & grade",
  footerNote: "Thank you for your business.",
  fontStyle: "sans",
  logoDataUrl: null,
  logoOpacity: 0.12,
  logoSize: 52,
  logoPosition: "center",
};

export const INVOICE_ACCENT_PRESETS: { name: string; hex: string }[] = [
  { name: "Studio Ink", hex: "#111111" },
  { name: "Cobalt", hex: "#2563EB" },
  { name: "Emerald", hex: "#059669" },
  { name: "Amber", hex: "#B45309" },
  { name: "Crimson", hex: "#DC2626" },
  { name: "Violet", hex: "#6D28D9" },
];

export const INVOICE_PAPER_PRESETS: { name: string; hex: string }[] = [
  { name: "Crisp White", hex: "#FFFFFF" },
  { name: "Warm Paper", hex: "#FAF9F6" },
  { name: "Cool Mist", hex: "#F8FAFC" },
  { name: "Soft Cream", hex: "#FFFDF5" },
];

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;

export function normalizeHexColor(value: unknown, fallback: string): string {
  if (typeof value === "string" && HEX_COLOR_RE.test(value.trim())) {
    return value.trim().toUpperCase();
  }
  return fallback;
}

export function hexToRgb(hex: string): [number, number, number] {
  const safe = normalizeHexColor(hex, "#111111").slice(1);
  return [
    parseInt(safe.slice(0, 2), 16),
    parseInt(safe.slice(2, 4), 16),
    parseInt(safe.slice(4, 6), 16),
  ];
}

export function normalizeInvoiceStyle(partial?: Partial<InvoiceStyle> | null): InvoiceStyle {
  const src = partial ?? {};
  const rawLogo = typeof src.logoDataUrl === "string" && SAFE_DATA_IMAGE_RE.test(src.logoDataUrl) ? src.logoDataUrl : null;
  const opacity = Number(src.logoOpacity);
  const size = Number(src.logoSize);
  const validPos: InvoiceLogoPosition[] = ["center", "top-right", "top-left", "bottom-right"];
  const validFont: InvoiceFontStyle[] = ["sans", "serif", "mono"];

  return {
    accentColor: normalizeHexColor(src.accentColor, DEFAULT_INVOICE_STYLE.accentColor),
    paperColor: normalizeHexColor(src.paperColor, DEFAULT_INVOICE_STYLE.paperColor),
    brandName:
      typeof src.brandName === "string" && src.brandName.trim()
        ? src.brandName.trim().slice(0, 60)
        : DEFAULT_INVOICE_STYLE.brandName,
    brandTagline:
      typeof src.brandTagline === "string"
        ? src.brandTagline.trim().slice(0, 90)
        : DEFAULT_INVOICE_STYLE.brandTagline,
    footerNote:
      typeof src.footerNote === "string"
        ? src.footerNote.trim().slice(0, 140)
        : DEFAULT_INVOICE_STYLE.footerNote,
    fontStyle: validFont.includes(src.fontStyle as InvoiceFontStyle)
      ? (src.fontStyle as InvoiceFontStyle)
      : DEFAULT_INVOICE_STYLE.fontStyle,
    logoDataUrl: rawLogo,
    logoOpacity: Number.isFinite(opacity) ? Math.min(0.45, Math.max(0.04, opacity)) : DEFAULT_INVOICE_STYLE.logoOpacity,
    logoSize: Number.isFinite(size) ? Math.min(85, Math.max(20, Math.round(size))) : DEFAULT_INVOICE_STYLE.logoSize,
    logoPosition: validPos.includes(src.logoPosition as InvoiceLogoPosition)
      ? (src.logoPosition as InvoiceLogoPosition)
      : DEFAULT_INVOICE_STYLE.logoPosition,
  };
}

export interface Client {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  company: string;
  currency: Currency;
  tax_rate: number;
}

export interface Preset {
  id: string;
  name: string;
  unit_price: number;
}

export interface LineItem {
  id: string;
  description: string;
  quantity: number;
  unit_price: number;
  preset_id?: string;
}

export interface Invoice {
  id: string;
  client_id: string;
  project_context: string;
  currency: Currency;
  tax_rate: number;
  discount: number;
  due_days: number;
  created_at: string;
  due_date: string;
  paid_at?: string;
  status: Status;
  line_items: LineItem[];
  turnaround_days: number;
  idempotency_key: string;
  billing_email?: string;
  billing_phone?: string;
  billing_address?: string;
  style?: InvoiceStyle;
}

/* ------------------------------------------------------------------ clients */

export const SEED_CLIENTS: Client[] = [];

export const LEGACY_SEED_CLIENT_IDS = new Set(["cli_001", "cli_002", "cli_003", "cli_004", "cli_005"]);
export const LEGACY_SEED_INVOICE_IDS = new Set([
  "INV-2026-0034",
  "INV-2026-0035",
  "INV-2026-0036",
  "INV-2026-0037",
  "INV-2026-0038",
  "INV-2026-0039",
  "INV-2026-0040",
  "INV-2026-0041",
  "INV-2026-0042",
]);
const LEGACY_SEED_IDEM_PREFIX = "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d";
const LEGACY_DEFAULT_NOTE_PREFIX = "Follow up with Priya";

export function stripLegacySeedClients(clients: Client[]): Client[] {
  return clients.filter((c) => !LEGACY_SEED_CLIENT_IDS.has(c.id));
}

export function stripLegacySeedInvoices(invoices: Invoice[]): Invoice[] {
  return invoices.filter(
    (inv) => !(LEGACY_SEED_INVOICE_IDS.has(inv.id) && inv.idempotency_key?.startsWith(LEGACY_SEED_IDEM_PREFIX)),
  );
}

export function stripLegacySeedNote(note: string | null): string {
  if (!note || note.trimStart().startsWith(LEGACY_DEFAULT_NOTE_PREFIX)) return "";
  return note;
}

/* -------------------------------------------------------------- presets */

export const SEED_PRESETS: Preset[] = [
  { id: "svc_yt", name: "YouTube Long-Form Edit (15 min)", unit_price: 250 },
  { id: "svc_reel", name: "Instagram Reels / Shorts (60s)", unit_price: 50 },
  { id: "svc_thumb", name: "Custom Thumbnail Design", unit_price: 30 },
  { id: "svc_grade", name: "Color Grading & Sound Design", unit_price: 100 },
  { id: "svc_rush", name: "24hr Rush Delivery Fee", unit_price: 75 },
];

export const SHORT_NAME: Record<string, string> = {
  svc_yt: "YT Edit",
  svc_reel: "Reels",
  svc_thumb: "Thumbnail",
  svc_grade: "Grade+Sound",
  svc_rush: "Rush Fee",
};

export const DUE_TERMS: { label: string; days: number }[] = [
  { label: "Due on Receipt (0)", days: 0 },
  { label: "Net 7", days: 7 },
  { label: "Net 15", days: 15 },
  { label: "Net 30", days: 30 },
];

/* ------------------------------------------------------------ date utils */

const DAY = 86_400_000;
const ISO_DATE_PREFIX_RE = /^(\d{4})-(\d{2})-(\d{2})/;

function parseCalendarParts(value: string | Date): { year: number; month: number; day: number } | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return {
      year: value.getFullYear(),
      month: value.getMonth() + 1,
      day: value.getDate(),
    };
  }
  const m = String(value || "").trim().match(ISO_DATE_PREFIX_RE);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return {
    year: parsed.getUTCFullYear(),
    month: parsed.getUTCMonth() + 1,
    day: parsed.getUTCDate(),
  };
}

export function iso(d: Date) {
  return d.toISOString();
}
export function daysAgo(n: number) {
  return iso(new Date(Date.now() - n * DAY));
}

export function toDateInputValue(value: string | Date = new Date()): string {
  const parts = parseCalendarParts(value);
  if (!parts) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export function dateInputToIso(dateStr: string): string {
  const m = String(dateStr || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    return `${toDateInputValue(new Date())}T00:00:00.000Z`;
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(utc.getTime())) {
    return `${toDateInputValue(new Date())}T00:00:00.000Z`;
  }
  return utc.toISOString();
}

export function addDaysToDateInput(dateStr: string, days: number): string {
  const isoStr = dateInputToIso(dateStr);
  const baseMs = Date.parse(isoStr);
  const offset = Math.round(Number(days) || 0) * DAY;
  const target = new Date(baseMs + offset);
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, "0")}-${String(target.getUTCDate()).padStart(2, "0")}`;
}

export function diffDaysBetweenDateInputs(startDateStr: string, endDateStr: string): number {
  const startMs = Date.parse(dateInputToIso(startDateStr));
  const endMs = Date.parse(dateInputToIso(endDateStr));
  return Math.max(0, Math.round((endMs - startMs) / DAY));
}

export function isDateInRange(value: string, fromDate: string, toDate: string): boolean {
  const target = toDateInputValue(value);
  if (fromDate && target < fromDate) return false;
  if (toDate && target > toDate) return false;
  return true;
}

export function fmtDate(value: string) {
  const parts = parseCalendarParts(value);
  if (!parts) return "—";
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function fmtShortDate(value: string) {
  const parts = parseCalendarParts(value);
  if (!parts) return "—";
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  });
}

export function dueLabel(inv: Invoice) {
  if (inv.status === "draft") return "not issued";
  if (inv.status === "paid") return "settled";
  const todayStr = toDateInputValue(new Date());
  const dueStr = toDateInputValue(inv.due_date);
  const diff = Math.round((Date.parse(dateInputToIso(dueStr)) - Date.parse(dateInputToIso(todayStr))) / DAY);
  if (diff < 0) return `${Math.abs(diff)}d overdue`;
  if (diff === 0) return "due today";
  return `in ${diff}d`;
}

/* --------------------------------------------------------------- totals */

export function subtotalOf(items: LineItem[]) {
  return items.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unit_price) || 0), 0);
}

export function totalsOf(inv: Pick<Invoice, "line_items" | "discount" | "tax_rate">) {
  const subtotal = subtotalOf(inv.line_items);
  const discount = Math.min(Number(inv.discount) || 0, subtotal);
  const taxable = subtotal - discount;
  const tax = (taxable * (Number(inv.tax_rate) || 0)) / 100;
  return { subtotal, discount, tax, total: taxable + tax };
}

export const CURRENCY_IN_INR: Record<Currency, number> = {
  INR: 1,
  USD: 84,
  EUR: 91,
  GBP: 107,
};

export function currencySymbol(currency: Currency): string {
  switch (currency) {
    case "INR":
      return "₹";
    case "EUR":
      return "€";
    case "GBP":
      return "£";
    case "USD":
    default:
      return "$";
  }
}

export function convertCurrency(amount: number, from: Currency, to: Currency): number {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (from === to) return safe;
  const inInr = safe * (CURRENCY_IN_INR[from] ?? 84);
  return inInr / (CURRENCY_IN_INR[to] ?? 84);
}

const fmtCache = new Map<string, Intl.NumberFormat>();
export function money(n: number, currency: Currency) {
  let f = fmtCache.get(currency);
  if (!f) {
    const locale = currency === "INR" ? "en-IN" : "en-US";
    f = new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
    fmtCache.set(currency, f);
  }
  return f.format(Number.isFinite(n) ? n : 0);
}

export function itemsSummary(items: LineItem[]) {
  const parts = items.slice(0, 3).map((i) => `${i.quantity}× ${SHORT_NAME[i.preset_id ?? ""] ?? i.description.slice(0, 14)}`);
  if (items.length > 3) parts.push(`+${items.length - 3}`);
  return parts.join("  ·  ");
}

export function nextInvoiceId(invoices: Invoice[]) {
  const nums = invoices
    .filter((i) => i.id.startsWith("INV-"))
    .map((i) => parseInt(i.id.split("-")[2] ?? "0", 10))
    .filter((n) => !Number.isNaN(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `INV-${new Date().getFullYear()}-${String(next).padStart(4, "0")}`;
}

export function nextDraftId(invoices: Invoice[]) {
  const nums = invoices
    .filter((i) => i.id.startsWith("DRF-"))
    .map((i) => parseInt(i.id.split("-")[2] ?? "0", 10))
    .filter((n) => !Number.isNaN(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `DRF-${new Date().getFullYear()}-${String(next).padStart(4, "0")}`;
}

export function convertDraftToFinalInvoice(draft: Invoice, allInvoices: Invoice[], now = new Date()): Invoice {
  const issueStr = draft.created_at ? toDateInputValue(draft.created_at) : toDateInputValue(now);
  const dueStr = draft.due_date ? toDateInputValue(draft.due_date) : addDaysToDateInput(issueStr, draft.due_days);
  const normalizedDueStr = dueStr < issueStr ? addDaysToDateInput(issueStr, draft.due_days) : dueStr;
  return {
    ...draft,
    id: nextInvoiceId(allInvoices),
    status: "sent",
    created_at: dateInputToIso(issueStr),
    due_date: dateInputToIso(normalizedDueStr),
    due_days: diffDaysBetweenDateInputs(issueStr, normalizedDueStr),
    paid_at: undefined,
    turnaround_days: 0,
  };
}

export function cloneInvoiceAsNewDraftTemplate(source: Invoice, newIdempotencyKey: string, now = new Date()): Invoice {
  const issueStr = toDateInputValue(now);
  const dueDays = Math.max(0, Number(source.due_days) || 0);
  const dueStr = addDaysToDateInput(issueStr, dueDays);
  return {
    ...source,
    id: "",
    status: "draft",
    created_at: dateInputToIso(issueStr),
    due_date: dateInputToIso(dueStr),
    paid_at: undefined,
    turnaround_days: 0,
    idempotency_key: newIdempotencyKey,
    line_items: source.line_items.map((li, idx) => ({
      ...li,
      id: `li_clone_${Date.now()}_${idx}`,
    })),
  };
}

/* ------------------------------------------------------------- initial data */

export function seedInvoices(): Invoice[] {
  return [];
}

export const DEFAULT_NOTE = "";

/* ---------------------------------------------------------------- events */

export interface Activity {
  key: string;
  time: string;
  label: string;
  meta: string;
  tone: "draft" | "sent" | "paid" | "pending" | "overdue";
}

export function timecode(value: string) {
  const d = new Date(value);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}:00`;
}

export function buildActivity(invoices: Invoice[], clients: Client[]): Activity[] {
  const ev: Activity[] = [];
  for (const inv of invoices) {
    const client = clients.find((c) => c.id === inv.client_id);
    const who = client ? client.company : inv.client_id;
    if (inv.status === "draft") {
      ev.push({
        key: inv.id + "-draft",
        time: inv.created_at,
        label: `${inv.id} saved as draft`,
        meta: who,
        tone: "draft",
      });
    } else if (inv.paid_at) {
      ev.push({ key: inv.id + "-paid", time: inv.paid_at, label: `${inv.id} settled`, meta: who, tone: "paid" });
      ev.push({ key: inv.id + "-sent", time: inv.created_at, label: `${inv.id} sent`, meta: who, tone: "sent" });
    } else {
      ev.push({
        key: inv.id + "-" + inv.status,
        time: inv.created_at,
        label: `${inv.id} ${inv.status === "overdue" ? "went overdue" : inv.status === "pending" ? "awaiting approval" : "sent"}`,
        meta: who,
        tone: inv.status as Activity["tone"],
      });
    }
  }
  return ev.sort((a, b) => +new Date(b.time) - +new Date(a.time)).slice(0, 7);
}
