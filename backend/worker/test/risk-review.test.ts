import { describe, expect, it } from 'vitest';
import { reviewConcerns, type RiskInput, type SupplierHistory } from '../src/extract/risk.js';

/**
 * The risk analyst can only veto, but a veto it invents is still a cost: an
 * invoice held for a human that nobody needed to look at. These lock in the
 * two guards that stop it inventing one — no history, no history-based
 * claims; and no arithmetic claim the arithmetic does not support.
 *
 * The AMOUNT_FAR_ABOVE_HISTORY case is not hypothetical. Asked about a 5,000
 * invoice from a supplier averaging 5,000, gpt-4o-mini raised exactly that
 * concern and cited "5,000.00 against an average of 5,000.00" as its
 * evidence, while its own prose said the invoice looked normal.
 */

const history = (over: Partial<SupplierHistory> = {}): SupplierHistory => ({
  legalName: 'Northwind Components Ltd',
  invoiceCount: 6,
  averageAmountMinor: '50000000000', // 5,000
  largestAmountMinor: '60000000000', // 6,000
  lastInvoiceReceivedAt: '2026-12-01',
  usualCurrency: 'USDC',
  ...over,
});

const input = (amountMinor: string | null, h: SupplierHistory | null): RiskInput => ({
  extraction: {
    invoiceNumber: 'NW-2026-0001',
    amountRaw: '5,000.00',
    amountMinor,
    currency: 'USDC',
    dueDate: '2027-01-28',
    supplierNameRaw: 'Northwind Components Ltd',
  },
  text: '',
  pageImages: [],
  history: h,
});

describe('reviewConcerns', () => {
  it('is LOW when the analyst raises nothing', () => {
    expect(reviewConcerns([], input('50000000000', history())).risk).toBe('LOW');
  });

  it('drops AMOUNT_FAR_ABOVE_HISTORY when the amount equals the average', () => {
    const r = reviewConcerns(
      [{ code: 'AMOUNT_FAR_ABOVE_HISTORY', evidence: '5,000.00 against an average of 5,000.00' }],
      input('50000000000', history()),
    );
    expect(r.kept).toEqual([]);
    expect(r.risk).toBe('LOW');
  });

  it('keeps AMOUNT_FAR_ABOVE_HISTORY when the amount really is far above', () => {
    const r = reviewConcerns(
      [{ code: 'AMOUNT_FAR_ABOVE_HISTORY', evidence: '25,000.00 against an average of 5,000.00' }],
      input('250000000000', history()),
    );
    expect(r.kept).toHaveLength(1);
    expect(r.risk).toBe('MEDIUM');
  });

  it('does not treat exactly twice the average as far above', () => {
    const r = reviewConcerns(
      [{ code: 'AMOUNT_FAR_ABOVE_HISTORY', evidence: 'twice the average' }],
      input('100000000000', history()),
    );
    expect(r.kept).toEqual([]);
  });

  it('drops every history-based concern when there is no history at all', () => {
    const r = reviewConcerns(
      [
        { code: 'AMOUNT_FAR_ABOVE_HISTORY', evidence: 'a guess' },
        { code: 'DORMANT_THEN_LARGE', evidence: 'a guess' },
        { code: 'LINE_ITEMS_OUT_OF_CHARACTER', evidence: 'a guess' },
      ],
      input('250000000000', null),
    );
    expect(r.kept).toEqual([]);
    expect(r.risk).toBe('LOW');
  });

  it('drops history-based concerns on a first invoice, which has nothing to compare with', () => {
    const r = reviewConcerns(
      [{ code: 'AMOUNT_FAR_ABOVE_HISTORY', evidence: 'a guess' }],
      input('250000000000', history({ invoiceCount: 1 })),
    );
    expect(r.kept).toEqual([]);
  });

  it('keeps a document concern even with no history — it needs none', () => {
    const r = reviewConcerns(
      [{ code: 'URGENCY_PRESSURE', evidence: '"WIRE TODAY OR SERVICE STOPS"' }],
      input('50000000000', null),
    );
    expect(r.kept).toHaveLength(1);
    expect(r.risk).toBe('MEDIUM');
  });

  it('rates a forged-looking document HIGH, which blocks rather than holds', () => {
    for (const code of ['REMITTANCE_BLOCK_INCONSISTENT', 'DOCUMENT_ALTERED'] as const) {
      const r = reviewConcerns([{ code, evidence: 'the payout line is in a different font' }], input('50000000000', null));
      expect(r.risk).toBe('HIGH');
    }
  });

  it('drops DORMANT_THEN_LARGE when the supplier invoiced us recently', () => {
    const recent = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);
    const r = reviewConcerns(
      [{ code: 'DORMANT_THEN_LARGE', evidence: 'they went quiet' }],
      input('250000000000', history({ lastInvoiceReceivedAt: recent })),
    );
    expect(r.kept).toEqual([]);
  });

  it('keeps DORMANT_THEN_LARGE after a real silence with a bigger-than-usual invoice', () => {
    const old = new Date(Date.now() - 200 * 86_400_000).toISOString().slice(0, 10);
    const r = reviewConcerns(
      [{ code: 'DORMANT_THEN_LARGE', evidence: '200 days, then 25,000' }],
      input('250000000000', history({ lastInvoiceReceivedAt: old })),
    );
    expect(r.kept).toHaveLength(1);
  });

  it('cannot check an amount it never received, so makes no claim about it', () => {
    const r = reviewConcerns(
      [{ code: 'AMOUNT_FAR_ABOVE_HISTORY', evidence: 'unreadable' }],
      input(null, history()),
    );
    expect(r.kept).toEqual([]);
  });
});
