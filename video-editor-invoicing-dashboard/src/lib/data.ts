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

export const SEED_CLIENTS: Client[] = [
  {
    id: "cli_001",
    name: "Alex Rivera",
    email: "alex@creatorstudio.com",
    phone: "+1 (310) 555-0148",
    address: "742 Sunset Blvd, Suite 400, Los Angeles, CA 90028",
    company: "Rivera Media LLC",
    currency: "USD",
    tax_rate: 0,
  },
  {
    id: "cli_002",
    name: "Priya Nandakumar",
    email: "priya@kestrelmedia.co",
    phone: "+91 98204 51290",
    address: "14th Main Rd, Indiranagar, Bengaluru, KA 560038",
    company: "Kestrel Media",
    currency: "INR",
    tax_rate: 18,
  },
  {
    id: "cli_003",
    name: "Tomás Beck",
    email: "tomas@beckco.studio",
    phone: "+34 911 23 45 89",
    address: "Calle de Velázquez 42, 28001 Madrid, Spain",
    company: "Beck & Co Studio",
    currency: "EUR",
    tax_rate: 21,
  },
  {
    id: "cli_004",
    name: "Hannah Whitfield",
    email: "hannah@northlinedocs.com",
    phone: "+44 20 7946 0921",
    address: "28 Redchurch St, Shoreditch, London E2 7DP, UK",
    company: "Northline Docs",
    currency: "GBP",
    tax_rate: 20,
  },
  {
    id: "cli_005",
    name: "Devon Osei",
    email: "devon@loopwork.tv",
    phone: "+1 (646) 555-0193",
    address: "185 Wythe Ave, Studio 3B, Brooklyn, NY 11249",
    company: "Loopwork Films",
    currency: "USD",
    tax_rate: 0,
  },
];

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

export function iso(d: Date) {
  return d.toISOString();
}
export function daysAgo(n: number) {
  return iso(new Date(Date.now() - n * DAY));
}

/** Date at a given day-of-month this month, clamped to "now" so it never sits in the future. */
function thisMonth(day: number, hour = 11) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), Math.min(day, now.getDate()), hour, 24);
  if (d.getTime() > now.getTime()) d.setTime(now.getTime() - (2 + (day % 4)) * 3_600_000);
  return d;
}

export function fmtDate(value: string) {
  return new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function fmtShortDate(value: string) {
  return new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

export function dueLabel(inv: Invoice) {
  if (inv.status === "draft") return "not issued";
  const diff = Math.round((new Date(inv.due_date).getTime() - Date.now()) / DAY);
  if (inv.status === "paid") return "settled";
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

const fmtCache = new Map<string, Intl.NumberFormat>();
export function money(n: number, currency: Currency) {
  let f = fmtCache.get(currency);
  if (!f) {
    f = new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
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
  const due = new Date(now.getTime() + (Number(draft.due_days) || 0) * DAY);
  return {
    ...draft,
    id: nextInvoiceId(allInvoices),
    status: "sent",
    created_at: iso(now),
    due_date: iso(due),
    paid_at: undefined,
    turnaround_days: 0,
  };
}

/* ------------------------------------------------------------- seed data */

interface SeedRow {
  id: string;
  client_id: string;
  ctx: string;
  items: [string, number, number, string?][];
  discount?: number;
  due_days: number;
  status: Status;
  turnaround?: number;
  paidDay?: number;
  age?: number;
}

const SEED_ROWS: SeedRow[] = [
  {
    id: "INV-2026-0042", client_id: "cli_001", ctx: "November YouTube & Reels editing batch",
    items: [["YouTube Long-Form Edit (15 min)", 2, 250, "svc_yt"], ["Instagram Reels / Shorts (60s)", 5, 50, "svc_reel"], ["Custom Thumbnail Design", 1, 30, "svc_thumb"]],
    discount: 50, due_days: 7, status: "sent", turnaround: 2, age: 3,
  },
  {
    id: "INV-2026-0041", client_id: "cli_002", ctx: "Kestrel docuseries ep. 3 — color pass",
    items: [["Color Grading & Sound Design", 4, 100, "svc_grade"], ["24hr Rush Delivery Fee", 1, 75, "svc_rush"]],
    due_days: 15, status: "pending", turnaround: 3, age: 6,
  },
  {
    id: "INV-2026-0040", client_id: "cli_004", ctx: "Northline cold-open re-cut + deliverables",
    items: [["YouTube Long-Form Edit (15 min)", 1, 250, "svc_yt"], ["Color Grading & Sound Design", 2, 100, "svc_grade"]],
    due_days: 30, status: "paid", turnaround: 6, paidDay: 4,
  },
  {
    id: "INV-2026-0039", client_id: "cli_003", ctx: "Beck & Co brand film v3 — final grade",
    items: [["Color Grading & Sound Design", 3, 100, "svc_grade"], ["Custom Thumbnail Design", 4, 30, "svc_thumb"]],
    discount: 25, due_days: 7, status: "overdue", turnaround: 4, age: 21,
  },
  {
    id: "INV-2026-0038", client_id: "cli_005", ctx: "Loopwork shorts pack — October run",
    items: [["Instagram Reels / Shorts (60s)", 12, 50, "svc_reel"]],
    due_days: 7, status: "paid", turnaround: 4, paidDay: 9,
  },
  {
    id: "INV-2026-0037", client_id: "cli_001", ctx: "October thumbnail refresh",
    items: [["Custom Thumbnail Design", 8, 30, "svc_thumb"]],
    due_days: 7, status: "paid", turnaround: 3, paidDay: 13,
  },
  {
    id: "INV-2026-0036", client_id: "cli_002", ctx: "Kestrel teaser — rush delivery",
    items: [["24hr Rush Delivery Fee", 2, 75, "svc_rush"], ["YouTube Long-Form Edit (15 min)", 1, 250, "svc_yt"]],
    due_days: 7, status: "overdue", turnaround: 5, age: 33,
  },
  {
    id: "INV-2026-0035", client_id: "cli_004", ctx: "Northline ep.2 sound design pass",
    items: [["Color Grading & Sound Design", 2, 100, "svc_grade"]],
    due_days: 15, status: "paid", turnaround: 8, paidDay: 17,
  },
  {
    id: "INV-2026-0034", client_id: "cli_003", ctx: "Beck & Co social cutdowns",
    items: [["Instagram Reels / Shorts (60s)", 6, 50, "svc_reel"]],
    due_days: 7, status: "paid", turnaround: 5, paidDay: 21,
  },
];

export function seedInvoices(): Invoice[] {
  return SEED_ROWS.map((row, idx) => {
    let created: Date;
    let paid: Date | undefined;
    if (row.status === "paid" && row.paidDay) {
      paid = thisMonth(row.paidDay);
      created = new Date(paid.getTime() - (row.turnaround ?? 4) * DAY);
    } else {
      created = new Date(Date.now() - (row.age ?? 10) * DAY);
    }
    const due = new Date(created.getTime() + row.due_days * DAY);
    const seedClient = SEED_CLIENTS.find((c) => c.id === row.client_id)!;
    return {
      id: row.id,
      client_id: row.client_id,
      project_context: row.ctx,
      currency: seedClient.currency,
      tax_rate: seedClient.tax_rate,
      discount: row.discount ?? 0,
      due_days: row.due_days,
      created_at: iso(created),
      due_date: iso(due),
      paid_at: paid ? iso(paid) : undefined,
      status: row.status,
      turnaround_days: row.turnaround ?? 0,
      idempotency_key: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d".replace(/^/, "") + idx,
      billing_email: seedClient.email,
      billing_phone: seedClient.phone,
      billing_address: seedClient.address,
      line_items: row.items.map(([description, quantity, unit_price, preset_id], i) => ({
        id: `li_${row.id}_${i}`,
        description,
        quantity,
        unit_price,
        preset_id,
      })),
    };
  });
}

export const DEFAULT_NOTE = `Follow up with Priya on ep.3 PO — she asked for a 15-day term.
Chase Beck & Co: 11 days late.
Lock December rate card before the 25th.`;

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
