import { describe, expect, it } from 'vitest';
import { addressChangedAt } from '../src/services/suppliers.js';

const monday = new Date('2026-12-28T10:00:00Z');
const today = new Date('2026-12-29T09:30:00Z');

describe('when a payout address last changed', () => {
  it('is never for a supplier that was only suspended and reactivated', () => {
    expect(addressChangedAt({ nonce: 0n, lastChangeAt: today }, { nonce: 0n, lastChangeAt: null })).toBeNull();
  });

  it('keeps the old date when a supplier is reactivated later', () => {
    expect(addressChangedAt({ nonce: 3n, lastChangeAt: today }, { nonce: 3n, lastChangeAt: monday })).toEqual(monday);
  });

  it('moves when a new address is accepted', () => {
    expect(addressChangedAt({ nonce: 4n, lastChangeAt: today }, { nonce: 3n, lastChangeAt: monday })).toEqual(today);
  });

  it('takes the date from the chain for a supplier we have not seen before', () => {
    expect(addressChangedAt({ nonce: 2n, lastChangeAt: today }, null)).toEqual(today);
  });
});
