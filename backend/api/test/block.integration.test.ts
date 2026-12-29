import { supplierId } from '@payeeproof/mldsa';
import { describe, expect, it } from 'vitest';
import { screen, statusFromFindings } from '../src/services/fraud.js';

/**
 * Gate B7 / checkpoint CP2 — the whole pitch, as an assertion.
 *
 * The full pipeline (upload -> OCR -> extract -> screen against the live
 * chain) is exercised by scripts/demo-block.sh, which needs Postgres, Redis
 * and the worker running. This test pins the decision itself, including the
 * property that makes the demo honest: the tampered copy differs from the
 * clean one in exactly one field.
 */

const GOOD = 'GB74GYKRVFTUQHZ4EHELX37CVEE2SJ6GIOS2G3KF75CBESEPDK3E4ZG5';
const ATTACKER = 'GB6JBESSNWES4HL3BHJUCBJWKDQ2BZJHCGHEKKXMEQUYUTIHYLXHADX2';

const SUPPLIER = {
  supplierId: supplierId('Northwind Components Ltd', 'GB-1234567'),
  legalName: 'Northwind Components Ltd',
  status: 'ACTIVE' as const,
  payoutDestination: GOOD,
  lastChangeAt: null,
};

const POLICY = {
  maxAmountMinor: 100_000_000_000n,
  allowedCurrencies: ['USDC'],
  cooldownSecs: 3600,
};

/** Identical invoices except for who gets paid. */
const invoice = (beneficiary: string) => ({
  id: 'i',
  invoiceNumber: 'NW-2026-0481',
  amountMinor: 50_000_000_000n,
  currency: 'USDC',
  beneficiary,
  docSha256: 'aa',
});

describe('CP2: the tampered invoice is blocked end to end', () => {
  it('verifies the legitimate invoice', () => {
    const findings = screen({
      invoice: invoice(GOOD),
      supplier: SUPPLIER,
      policy: POLICY,
      duplicateOnChain: false,
      duplicateInDb: false,
      now: new Date(),
    });
    expect(statusFromFindings(findings)).toBe('VERIFIED');
    expect(findings).toHaveLength(0);
  });

  it('blocks the tampered copy with BENEFICIARY_MISMATCH', () => {
    const findings = screen({
      invoice: invoice(ATTACKER),
      supplier: SUPPLIER,
      policy: POLICY,
      duplicateOnChain: false,
      duplicateInDb: false,
      now: new Date(),
    });

    expect(statusFromFindings(findings)).toBe('BLOCKED');
    const block = findings.find((f) => f.code === 'BENEFICIARY_MISMATCH');
    expect(block).toBeDefined();
    expect(block!.severity).toBe('BLOCK');
    expect(block!.expected).toBe(GOOD);
    expect(block!.observed).toBe(ATTACKER);
    // The copy the Fraud Center renders verbatim.
    expect(block!.detail).toContain('never');
    expect(block!.detail).toContain('authorised');
  });

  it('is a one-field difference, which is how real invoice fraud works', () => {
    const clean = invoice(GOOD);
    const bad = invoice(ATTACKER);
    const differing = (Object.keys(clean) as Array<keyof typeof clean>).filter(
      (k) => clean[k] !== bad[k],
    );
    expect(differing).toEqual(['beneficiary']);
  });

  it('would still block even if the amount and number look perfect', () => {
    // No AMOUNT_OVER_POLICY, no CURRENCY_MISMATCH, no duplicate — the payout
    // address alone is enough to refuse.
    const findings = screen({
      invoice: invoice(ATTACKER),
      supplier: SUPPLIER,
      policy: POLICY,
      duplicateOnChain: false,
      duplicateInDb: false,
      now: new Date(),
    });
    expect(findings.filter((f) => f.severity === 'BLOCK')).toHaveLength(1);
  });
});
