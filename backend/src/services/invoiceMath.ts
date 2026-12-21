import crypto from 'node:crypto';
import type { LineItem } from '../types.js';

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export function round2(n: number): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export interface NormalizedInvoiceMath {
  lineItems: Array<LineItem & { line_total: number }>;
  subtotal: number;
  discount: number;
  discountPct: number;
  taxableAmount: number;
  taxRate: number;
  taxAmount: number;
  grandTotal: number;
  grandTotalFormatted: string;
  subtotalFormatted: string;
  discountFormatted: string;
  taxAmountFormatted: string;
  amountInWords: string;
}

export function computeInvoiceMath(input: {
  lineItems: LineItem[];
  currency: string;
  discount?: number;
  taxRate?: number;
}): NormalizedInvoiceMath {
  const currency = (input.currency || 'INR').trim().toUpperCase();
  const normalizedItems = input.lineItems.map((item) => {
    const qty = Number(item.quantity);
    const unitPrice = Number(item.unit_price);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error(`Invalid line item quantity for "${item.description}"`);
    }
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new Error(`Invalid line item unit_price for "${item.description}"`);
    }
    const lineTotal = round2(qty * unitPrice);
    return {
      description: item.description.trim(),
      quantity: round2(qty),
      unit_price: round2(unitPrice),
      line_total: lineTotal,
    };
  });

  const subtotal = round2(
    normalizedItems.reduce((sum, item) => sum + item.line_total, 0)
  );

  const rawDiscount = Number(input.discount ?? 0);
  const safeRawDiscount = Number.isFinite(rawDiscount) ? rawDiscount : 0;
  const discount = round2(Math.min(Math.max(0, safeRawDiscount), subtotal));
  const discountPct = subtotal > 0 ? round2((discount / subtotal) * 100) : 0;

  const taxableAmount = round2(Math.max(0, subtotal - discount));
  const rawTaxRate = Number(input.taxRate ?? 0);
  const taxRate = Number.isFinite(rawTaxRate)
    ? round2(Math.min(Math.max(0, rawTaxRate), 100))
    : 0;
  const taxAmount = round2((taxableAmount * taxRate) / 100);
  const grandTotal = round2(taxableAmount + taxAmount);

  return {
    lineItems: normalizedItems,
    subtotal,
    discount,
    discountPct,
    taxableAmount,
    taxRate,
    taxAmount,
    grandTotal,
    grandTotalFormatted: formatCurrency(grandTotal, currency),
    subtotalFormatted: formatCurrency(subtotal, currency),
    discountFormatted: formatCurrency(discount, currency),
    taxAmountFormatted: formatCurrency(taxAmount, currency),
    amountInWords: amountToWords(grandTotal, currency),
  };
}

export function formatCurrency(amount: number, currency = 'INR'): string {
  const code = (currency || 'INR').trim().toUpperCase();
  const locale = code === 'INR' ? 'en-IN' : 'en-US';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: code,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(round2(amount));
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function twoDigitWords(n: number): string {
  if (n < 20) return ONES[n] ?? '';
  const ten = Math.floor(n / 10);
  const one = n % 10;
  return one > 0 ? `${TENS[ten]}-${ONES[one]}` : (TENS[ten] ?? '');
}

function threeDigitWords(n: number, useAndBeforeRemainder: boolean): string {
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  const parts: string[] = [];
  if (hundreds > 0) {
    parts.push(`${ONES[hundreds]} Hundred`);
  }
  if (rem > 0) {
    if (hundreds > 0 && useAndBeforeRemainder) {
      parts.push(`And ${twoDigitWords(rem)}`);
    } else {
      parts.push(twoDigitWords(rem));
    }
  }
  return parts.join(' ');
}

function indianIntegerToWords(num: number): string {
  if (num === 0) return 'Zero';

  const crores = Math.floor(num / 10_000_000);
  let rem = num % 10_000_000;
  const lakhs = Math.floor(rem / 100_000);
  rem %= 100_000;
  const thousands = Math.floor(rem / 1000);
  rem %= 1000;
  const hundreds = Math.floor(rem / 100);
  const tensUnits = rem % 100;

  const parts: string[] = [];
  if (crores > 0) {
    parts.push(`${indianIntegerToWords(crores)} Crore`);
  }
  if (lakhs > 0) {
    parts.push(`${twoDigitWords(lakhs)} Lakh`);
  }
  if (thousands > 0) {
    parts.push(`${twoDigitWords(thousands)} Thousand`);
  }
  if (hundreds > 0) {
    parts.push(`${ONES[hundreds]} Hundred`);
  }
  if (tensUnits > 0) {
    if (parts.length > 0) {
      parts.push(`And ${twoDigitWords(tensUnits)}`);
    } else {
      parts.push(twoDigitWords(tensUnits));
    }
  }
  return parts.join(' ');
}

function internationalIntegerToWords(num: number): string {
  if (num === 0) return 'Zero';
  const scales = ['', 'Thousand', 'Million', 'Billion', 'Trillion'];
  const groups: number[] = [];
  let n = num;
  while (n > 0) {
    groups.push(n % 1000);
    n = Math.floor(n / 1000);
  }
  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i -= 1) {
    const g = groups[i] ?? 0;
    if (g === 0) continue;
    const scale = scales[i] ?? '';
    const words = threeDigitWords(g, true);
    parts.push(scale ? `${words} ${scale}` : words);
  }
  return parts.join(' ');
}

const CURRENCY_WORD_NAMES: Record<string, { major: string; minor: string }> = {
  INR: { major: 'Rupees', minor: 'Paise' },
  USD: { major: 'Dollars', minor: 'Cents' },
  EUR: { major: 'Euros', minor: 'Cents' },
  GBP: { major: 'Pounds', minor: 'Pence' },
  AUD: { major: 'Australian Dollars', minor: 'Cents' },
  CAD: { major: 'Canadian Dollars', minor: 'Cents' },
  SGD: { major: 'Singapore Dollars', minor: 'Cents' },
  AED: { major: 'Dirhams', minor: 'Fils' },
};

/**
 * Converts a monetary amount into English words.
 * Uses Indian numbering (Crore / Lakh / Thousand / Hundred) for INR,
 * e.g. 36050 -> "Thirty-Six Thousand And Fifty Rupees".
 */
export function amountToWords(amount: number, currency = 'INR'): string {
  const code = (currency || 'INR').trim().toUpperCase();
  const safeAmount = Math.max(0, round2(amount));
  const whole = Math.floor(safeAmount);
  const fraction = Math.round((safeAmount - whole) * 100);

  const names = CURRENCY_WORD_NAMES[code] ?? { major: code, minor: 'Cents' };
  const intWords =
    code === 'INR'
      ? indianIntegerToWords(whole)
      : internationalIntegerToWords(whole);

  if (fraction === 0) {
    return `${intWords} ${names.major}`;
  }
  const fracWords = twoDigitWords(fraction);
  return `${intWords} ${names.major} And ${fracWords} ${names.minor}`;
}

/**
 * Returns today's calendar date (YYYY-MM-DD) in Asia/Kolkata timezone.
 */
export function getTodayIST(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DEFAULT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function parseIsoDateUTC(dateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) {
    throw new Error(`Invalid ISO date string: "${dateStr}"`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return new Date(Date.UTC(year, month - 1, day));
}

function formatUtcIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Computes the Indian Financial Year (Apr–Mar) label from an ISO date string.
 * Examples:
 * - "2026-03-31" -> "25-26"
 * - "2026-04-01" -> "26-27"
 * - "2027-01-15" -> "26-27"
 */
export function getIndianFinancialYear(dateStr: string): string {
  const dt = parseIsoDateUTC(dateStr);
  const fullYear = dt.getUTCFullYear();
  const month = dt.getUTCMonth() + 1; // 1..12
  const startYear = month >= 4 ? fullYear : fullYear - 1;
  const endYear = startYear + 1;
  const sy = String(startYear).slice(-2);
  const ey = String(endYear).slice(-2);
  return `${sy}-${ey}`;
}

export function getCalendarYear(dateStr: string): string {
  const dt = parseIsoDateUTC(dateStr);
  return String(dt.getUTCFullYear());
}

export function computeDueDate(issueDate: string, dueDays: number): string {
  const base = parseIsoDateUTC(issueDate);
  const safeDays = Math.max(0, Math.floor(Number.isFinite(dueDays) ? dueDays : 7));
  base.setUTCDate(base.getUTCDate() + safeDays);
  return formatUtcIsoDate(base);
}

export function computeDaysOverdue(dueDate: string, todayIST: string = getTodayIST()): number {
  const due = parseIsoDateUTC(dueDate);
  const today = parseIsoDateUTC(todayIST);
  const diffMs = today.getTime() - due.getTime();
  return Math.max(0, Math.floor(diffMs / 86_400_000));
}

export function formatDisplayDate(dateStr: string, currency = 'INR'): string {
  const dt = parseIsoDateUTC(dateStr);
  const day = String(dt.getUTCDate()).padStart(2, '0');
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const year = dt.getUTCFullYear();
  if ((currency || 'INR').toUpperCase() === 'INR') {
    return `${day}/${month}/${year}`;
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function computeDedupeHash(
  ownerId: string,
  clientEmail: string,
  grandTotal: number,
  issueDate: string
): string {
  return crypto
    .createHash('sha256')
    .update(`${ownerId}|${clientEmail.trim().toLowerCase()}|${round2(grandTotal).toFixed(2)}|${issueDate.trim()}`)
    .digest('hex');
}

export function slugifyClient(nameOrCompany: string): string {
  const cleaned = (nameOrCompany || 'client')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned || 'client';
}

export function buildPdfFilename(invoiceNumber: string, clientName: string): string {
  const safeNum = invoiceNumber.trim().replace(/[\/\\:*?"<>|]+/g, '_');
  const slug = slugifyClient(clientName);
  return `${safeNum}_${slug}.pdf`;
}

export function getDefaultApprovalThreshold(currency: string): number {
  return (currency || 'INR').trim().toUpperCase() === 'INR' ? 50_000 : 1_000;
}
