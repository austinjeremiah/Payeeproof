import { describe, expect, it } from 'vitest';
import { CONCERN_CATALOG, reviewConcerns, type RiskInput, type SupplierHistory } from '../src/extract/risk.js';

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

const input = (
  amountMinor: string | null,
  h: SupplierHistory | null,
  fonts?: string[],
): RiskInput => ({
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
  fonts,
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

  it('rates a forged-looking document HIGH, which brings a person in', () => {
    for (const code of ['REMITTANCE_BLOCK_INCONSISTENT', 'DOCUMENT_ALTERED'] as const) {
      const r = reviewConcerns([{ code, evidence: 'the payout line is in a different font' }], input('50000000000', null));
      expect(r.risk).toBe('HIGH');
    }
  });

  it('drops a different-typeface claim when the page is set in one family', () => {
    // Helvetica and Helvetica-Bold are one face in two weights. A model that
    // calls that a mismatched block is describing something that is not there.
    const r = reviewConcerns(
      [{ code: 'REMITTANCE_BLOCK_INCONSISTENT', evidence: 'the remittance block uses a different typeface' }],
      input('50000000000', null, ['Helvetica', 'Helvetica-Bold']),
    );
    expect(r.kept).toEqual([]);
    expect(r.risk).toBe('LOW');
  });

  it('keeps it when the page really is set in two different faces', () => {
    const r = reviewConcerns(
      [{ code: 'REMITTANCE_BLOCK_INCONSISTENT', evidence: 'the remittance block uses a different typeface' }],
      input('50000000000', null, ['Helvetica', 'Courier']),
    );
    expect(r.kept).toHaveLength(1);
    expect(r.risk).toBe('HIGH');
  });

  it('keeps it when the fonts cannot be read, since the check can only refute', () => {
    // A scan has no font table. Silence is not evidence the claim is false.
    const r = reviewConcerns(
      [{ code: 'REMITTANCE_BLOCK_INCONSISTENT', evidence: 'the block looks pasted in' }],
      input('50000000000', null, []),
    );
    expect(r.kept).toHaveLength(1);
    expect(r.risk).toBe('HIGH');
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

describe('the concern vocabulary', () => {
  /**
   * The line that keeps the analyst honest. A concern about this supplier's
   * past is a claim about numbers, so it must be one we can test against
   * numbers we actually hold. Two codes were removed for failing this —
   * their usual payment terms and their usual line items, neither recorded
   * anywhere. Asked about line items regardless, the model reported that
   * past invoices "typically have higher total values with different
   * combinations of items", having been shown no past line item at all.
   */
  it('can check every concern that rests on this supplier history', () => {
    const unfounded = CONCERN_CATALOG.filter((c) => c.needsBaseline && !c.checkable);
    expect(unfounded.map((c) => c.code)).toEqual([]);
  });

  it('only treats a forged-looking document as severe', () => {
    expect(CONCERN_CATALOG.filter((c) => c.severe).map((c) => c.code).sort()).toEqual([
      'DOCUMENT_ALTERED',
      'REMITTANCE_BLOCK_INCONSISTENT',
    ]);
  });
});
