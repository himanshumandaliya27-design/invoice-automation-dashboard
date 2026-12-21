import { describe, expect, it } from 'vitest';
import {
  amountToWords,
  buildPdfFilename,
  computeDaysOverdue,
  computeDedupeHash,
  computeDueDate,
  computeInvoiceMath,
  formatCurrency,
  getDefaultApprovalThreshold,
  getIndianFinancialYear,
} from './invoiceMath.js';

describe('invoiceMath', () => {
  it('formats INR 36050 with en-IN grouping and exact Indian words', () => {
    expect(formatCurrency(36050, 'INR')).toBe('₹36,050.00');
    expect(amountToWords(36050, 'INR')).toBe('Thirty-Six Thousand And Fifty Rupees');
  });

  it('formats large INR amounts using Lakh/Crore and handles paise', () => {
    expect(formatCurrency(1250000, 'INR')).toBe('₹12,50,000.00');
    expect(amountToWords(1250000, 'INR')).toBe('Twelve Lakh Fifty Thousand Rupees');
    expect(amountToWords(36050.75, 'INR')).toBe(
      'Thirty-Six Thousand And Fifty Rupees And Seventy-Five Paise'
    );
    expect(amountToWords(0, 'INR')).toBe('Zero Rupees');
  });

  it('formats USD using en-US locale and international words', () => {
    expect(formatCurrency(1250.5, 'USD')).toBe('$1,250.50');
    expect(amountToWords(1250.5, 'USD')).toBe(
      'One Thousand Two Hundred And Fifty Dollars And Fifty Cents'
    );
  });

  it('clamps discount to [0, subtotal] and calculates tax deterministically', () => {
    const clampedHigh = computeInvoiceMath({
      lineItems: [{ description: 'Reel edit', quantity: 2, unit_price: 5000 }],
      currency: 'INR',
      discount: 25000,
      taxRate: 18,
    });
    expect(clampedHigh.subtotal).toBe(10000);
    expect(clampedHigh.discount).toBe(10000);
    expect(clampedHigh.discountPct).toBe(100);
    expect(clampedHigh.taxableAmount).toBe(0);
    expect(clampedHigh.taxAmount).toBe(0);
    expect(clampedHigh.grandTotal).toBe(0);

    const clampedNegative = computeInvoiceMath({
      lineItems: [{ description: 'Color grade', quantity: 1, unit_price: 10000 }],
      currency: 'INR',
      discount: -500,
      taxRate: 18,
    });
    expect(clampedNegative.discount).toBe(0);
    expect(clampedNegative.taxAmount).toBe(1800);
    expect(clampedNegative.grandTotal).toBe(11800);
    expect(clampedNegative.grandTotalFormatted).toBe('₹11,800.00');
  });

  it('calculates Indian Financial Year Apr–Mar rollover boundaries accurately', () => {
    expect(getIndianFinancialYear('2026-03-31')).toBe('25-26');
    expect(getIndianFinancialYear('2026-04-01')).toBe('26-27');
    expect(getIndianFinancialYear('2026-12-31')).toBe('26-27');
    expect(getIndianFinancialYear('2027-01-01')).toBe('26-27');
    expect(getIndianFinancialYear('2027-03-31')).toBe('26-27');
    expect(getIndianFinancialYear('2027-04-01')).toBe('27-28');
  });

  it('uses currency-aware default approval thresholds', () => {
    expect(getDefaultApprovalThreshold('INR')).toBe(50000);
    expect(getDefaultApprovalThreshold('USD')).toBe(1000);
    expect(getDefaultApprovalThreshold('EUR')).toBe(1000);
  });

  it('computes due dates, overdue days, filenames, and owner-scoped dedupe hashes', () => {
    expect(computeDueDate('2026-03-28', 7)).toBe('2026-04-04');
    expect(computeDaysOverdue('2026-12-20', '2026-12-20')).toBe(0);
    expect(computeDaysOverdue('2026-12-20', '2026-12-27')).toBe(7);
    expect(buildPdfFilename('INV/26-27/0022', 'Hardik Nahar')).toBe(
      'INV_26-27_0022_hardik-nahar.pdf'
    );
    const hashA = computeDedupeHash('owner-a', 'client@x.com', 36050, '2026-12-21');
    const hashB = computeDedupeHash('owner-b', 'client@x.com', 36050, '2026-12-21');
    expect(hashA).toHaveLength(64);
    expect(hashA).not.toBe(hashB);
  });
});
