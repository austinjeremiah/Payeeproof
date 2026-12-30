import { describe, expect, it } from 'vitest';
import { mandateDigest, signMandate, verifyMandate, type MandateTerms } from '../src/services/mandate-signing.js';

/**
 * The mandate is the only place a person hands an agent authority to spend.
 * Before it was signed it was a row in a database: raising the ceiling from
 * 1,000 to 1,000,000 with any SQL client would have gone unnoticed, and the
 * agent would have paid up to the new figure without anyone having agreed to
 * it. These hold the line that closed that.
 */

const terms = (over: Partial<MandateTerms> = {}): MandateTerms => ({
  supplierId: 'f780d60e10a6c530cfd05e78c0d4c8af7ceb9be76b888068a4a9bb19bf93fde8',
  maxAmountMinor: 100_000_000_000n, // 10,000
  allowedCurrencies: ['USDC'],
  expiresAt: null,
  ...over,
});

describe('the mandate digest', () => {
  it('is the same for the same terms', () => {
    expect(mandateDigest(terms())).toBe(mandateDigest(terms()));
  });

  it('does not care what order the currencies were written in', () => {
    expect(mandateDigest(terms({ allowedCurrencies: ['USDC', 'EURC'] })))
      .toBe(mandateDigest(terms({ allowedCurrencies: ['EURC', 'USDC'] })));
  });

  it('changes when the ceiling changes', () => {
    expect(mandateDigest(terms({ maxAmountMinor: 1_000_000_000_000n })))
      .not.toBe(mandateDigest(terms()));
  });

  it('changes when a currency is added', () => {
    expect(mandateDigest(terms({ allowedCurrencies: ['USDC', 'XLM'] })))
      .not.toBe(mandateDigest(terms()));
  });

  it('changes when the expiry moves', () => {
    expect(mandateDigest(terms({ expiresAt: new Date('2027-01-01T00:00:00Z') })))
      .not.toBe(mandateDigest(terms()));
  });

  it('changes when it is for a different supplier', () => {
    expect(mandateDigest(terms({ supplierId: 'a'.repeat(64) }))).not.toBe(mandateDigest(terms()));
  });
});

describe('verifying a mandate', () => {
  it('accepts terms the buyer actually signed', () => {
    expect(verifyMandate(terms(), signMandate(terms()))).toEqual({ valid: true });
  });

  /** The attack this exists for: edit the row, leave the signature alone. */
  it('refuses a ceiling raised after signing', () => {
    const signed = signMandate(terms());
    const r = verifyMandate(terms({ maxAmountMinor: 10_000_000_000_000n }), signed);
    expect(r.valid).toBe(false);
    expect(r).toMatchObject({ reason: expect.stringContaining('edited') });
  });

  it('refuses a currency added after signing', () => {
    const signed = signMandate(terms());
    expect(verifyMandate(terms({ allowedCurrencies: ['USDC', 'XLM'] }), signed).valid).toBe(false);
  });

  it('refuses an expiry pushed back after signing', () => {
    const signed = signMandate(terms({ expiresAt: new Date('2027-01-01T00:00:00Z') }));
    expect(verifyMandate(terms({ expiresAt: new Date('2030-01-01T00:00:00Z') }), signed).valid).toBe(false);
  });

  it("refuses one supplier's mandate reused for another", () => {
    const signed = signMandate(terms());
    expect(verifyMandate(terms({ supplierId: 'b'.repeat(64) }), signed).valid).toBe(false);
  });

  it('refuses a mandate with no signature at all', () => {
    const r = verifyMandate(terms(), { termsDigest: null, signature: null, signedBy: null });
    expect(r.valid).toBe(false);
    expect(r).toMatchObject({ reason: expect.stringContaining('no signature') });
  });

  it('refuses a signature that is not a signature', () => {
    const signed = signMandate(terms());
    expect(verifyMandate(terms(), { ...signed, signature: 'bm90IGEgc2lnbmF0dXJl' }).valid).toBe(false);
  });

  it('refuses a digest that does not match its own terms', () => {
    // Someone rewrites the digest to match edited terms but cannot re-sign.
    const signed = signMandate(terms());
    const edited = terms({ maxAmountMinor: 10_000_000_000_000n });
    const r = verifyMandate(edited, { ...signed, termsDigest: mandateDigest(edited) });
    expect(r.valid).toBe(false);
    expect(r).toMatchObject({ reason: expect.stringContaining('does not verify') });
  });
});
