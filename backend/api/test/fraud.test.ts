import { describe, expect, it } from 'vitest';
import {
  screen,
  statusFromFindings,
  type ScreeningInput,
} from '../src/services/fraud.js';

const GOOD = 'GB74GYKRVFTUQHZ4EHELX37CVEE2SJ6GIOS2G3KF75CBESEPDK3E4ZG5';
const BAD = 'GB6JBESSNWES4HL3BHJUCBJWKDQ2BZJHCGHEKKXMEQUYUTIHYLXHADX2';

const base = (): ScreeningInput => ({
  invoice: {
    id: 'i1',
    invoiceNumber: 'NW-2026-0481',
    amountMinor: 50_000_000_000n,
    currency: 'USDC',
    beneficiary: GOOD,
    docSha256: 'aa',
  },
  supplier: {
    supplierId: 's1',
    legalName: 'Northwind Components Ltd',
    status: 'ACTIVE',
    payoutDestination: GOOD,
    lastChangeAt: null,
  },
  policy: {
    maxAmountMinor: 100_000_000_000n,
    allowedCurrencies: ['USDC'],
    cooldownSecs: 3600,
  },
  duplicateOnChain: false,
  duplicateInDb: false,
  now: new Date(),
});

describe('fraud engine', () => {
  it('blocks a second upload of the same invoice', () => {
    const f = screen({ ...base(), sameInvoiceInDb: true, duplicateInDb: true });
    expect(f.map((x) => [x.code, x.severity])).toEqual([['DUPLICATE_INVOICE', 'BLOCK']]);
  });

  it('blocks another copy of a paid invoice, even with the right address', () => {
    const f = screen({ ...base(), numberAlreadyPaid: true });
    expect(f.map((x) => [x.code, x.severity])).toEqual([['DUPLICATE_INVOICE', 'BLOCK']]);
  });

  it('blocks a supplier that is not registered on-chain yet', () => {
    const i = base();
    i.supplier!.status = 'PENDING';
    expect(screen(i).map((x) => x.code)).toEqual(['UNREGISTERED_SUPPLIER']);
  });

  it('passes a clean invoice', () => {
    const f = screen(base());
    expect(f.filter((x) => x.severity === 'BLOCK')).toHaveLength(0);
    expect(statusFromFindings(f)).toBe('VERIFIED');
  });

  it('blocks a beneficiary mismatch — the headline finding', () => {
    const i = base();
    i.invoice.beneficiary = BAD;
    const f = screen(i);
    expect(f[0]!.code).toBe('BENEFICIARY_MISMATCH');
    expect(f[0]!.severity).toBe('BLOCK');
    expect(f[0]!.expected).toBe(GOOD);
    expect(f[0]!.observed).toBe(BAD);
    expect(statusFromFindings(f)).toBe('BLOCKED');
  });

  it('blocks when no address could be read, rather than inferring one', () => {
    const i = base();
    i.invoice.beneficiary = null;
    const f = screen(i);
    expect(f.some((x) => x.code === 'BENEFICIARY_MISMATCH' && x.severity === 'BLOCK')).toBe(true);
  });

  it('blocks an unregistered supplier and stops there', () => {
    const i = base();
    i.supplier = null;
    const f = screen(i);
    expect(f[0]!.code).toBe('UNREGISTERED_SUPPLIER');
    expect(f).toHaveLength(1);
  });

  it('blocks a suspended supplier', () => {
    const i = base();
    i.supplier!.status = 'SUSPENDED';
    expect(screen(i).some((x) => x.code === 'SUPPLIER_SUSPENDED')).toBe(true);
  });

  it('blocks over-policy amounts', () => {
    const i = base();
    i.invoice.amountMinor = 200_000_000_000n;
    expect(screen(i).some((x) => x.code === 'AMOUNT_OVER_POLICY')).toBe(true);
  });

  it('blocks an unreadable amount', () => {
    const i = base();
    i.invoice.amountMinor = null;
    expect(screen(i).some((x) => x.code === 'AMOUNT_OVER_POLICY')).toBe(true);
  });

  it('blocks a disallowed currency', () => {
    const i = base();
    i.invoice.currency = 'EURC';
    expect(screen(i).some((x) => x.code === 'CURRENCY_MISMATCH')).toBe(true);
  });

  it('blocks an on-chain duplicate, warns on a db duplicate', () => {
    const a = base();
    a.duplicateOnChain = true;
    expect(screen(a).find((x) => x.code === 'DUPLICATE_INVOICE')!.severity).toBe('BLOCK');
    const b = base();
    b.duplicateInDb = true;
    expect(screen(b).find((x) => x.code === 'DUPLICATE_INVOICE')!.severity).toBe('WARN');
  });

  it('warns on a recent destination change without blocking it', () => {
    const i = base();
    i.supplier!.lastChangeAt = new Date(Date.now() - 60_000);
    const f = screen(i);
    expect(f.find((x) => x.code === 'DESTINATION_RECENTLY_CHANGED')!.severity).toBe('WARN');
    // A signed, approved change is legitimate by construction — blocking it
    // would make the whole feature useless.
    expect(statusFromFindings(f)).toBe('VERIFIED');
  });

  it('does not warn once the cooldown has elapsed', () => {
    const i = base();
    i.supplier!.lastChangeAt = new Date(Date.now() - 7200_000);
    expect(screen(i).some((x) => x.code === 'DESTINATION_RECENTLY_CHANGED')).toBe(false);
  });

  it('flags multiple addresses as INFO without blocking', () => {
    const i = base();
    i.invoice.ambiguousAddresses = [GOOD, BAD];
    const f = screen(i);
    const info = f.find((x) => x.severity === 'INFO');
    expect(info?.observed).toContain('2 addresses');
    expect(statusFromFindings(f)).toBe('VERIFIED');
  });

  it('emits all seven finding codes across the suite', () => {
    const seen = new Set<string>();
    const cases: ScreeningInput[] = [];

    const mismatch = base(); mismatch.invoice.beneficiary = BAD; cases.push(mismatch);
    const unreg = base(); unreg.supplier = null; cases.push(unreg);
    const over = base(); over.invoice.amountMinor = 200_000_000_000n; cases.push(over);
    const dupe = base(); dupe.duplicateOnChain = true; cases.push(dupe);
    const susp = base(); susp.supplier!.status = 'SUSPENDED'; cases.push(susp);
    const recent = base(); recent.supplier!.lastChangeAt = new Date(Date.now() - 1000); cases.push(recent);
    const cur = base(); cur.invoice.currency = 'EURC'; cases.push(cur);

    for (const c of cases) for (const f of screen(c)) seen.add(f.code);

    expect([...seen].sort()).toEqual(
      [
        'AMOUNT_OVER_POLICY',
        'BENEFICIARY_MISMATCH',
        'CURRENCY_MISMATCH',
        'DESTINATION_RECENTLY_CHANGED',
        'DUPLICATE_INVOICE',
        'SUPPLIER_SUSPENDED',
        'UNREGISTERED_SUPPLIER',
      ].sort(),
    );
  });
});
