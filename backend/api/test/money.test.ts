import { describe, expect, it } from 'vitest';
import { formatDisplay, formatMinor, parseAmountToMinor } from '../src/money.js';

// Catches the single most likely money bug in the project: a 2-decimal
// assumption from the invoice PDF applied to a 7-decimal Stellar asset.
describe('money', () => {
  it('parses the demo amount exactly', () => {
    expect(parseAmountToMinor('$5,000.00')).toBe(50_000_000_000n);
    expect(parseAmountToMinor('5000')).toBe(50_000_000_000n);
    expect(parseAmountToMinor('5000.0000000')).toBe(50_000_000_000n);
  });

  it('round-trips', () => {
    expect(formatMinor(50_000_000_000n)).toBe('5000.0000000');
    expect(formatDisplay(50_000_000_000n)).toBe('5,000.00 USDC');
  });

  it('does not lose the 7th decimal', () => {
    expect(parseAmountToMinor('0.1234567')).toBe(1_234_567n);
  });

  it('truncates beyond 7 decimals rather than rounding up into real money', () => {
    expect(parseAmountToMinor('0.12345678')).toBe(1_234_567n);
  });

  it('handles negatives both ways', () => {
    expect(parseAmountToMinor('-5,000.00')).toBe(-50_000_000_000n);
    expect(formatMinor(-50_000_000_000n)).toBe('-5000.0000000');
    expect(formatDisplay(-50_000_000_000n)).toBe('-5,000.00 USDC');
  });

  it('groups large amounts for the UI', () => {
    expect(formatDisplay(12_345_678_900_000n)).toBe('1,234,567.89 USDC');
  });

  it('rejects junk', () => {
    expect(() => parseAmountToMinor('five thousand')).toThrow();
    expect(() => parseAmountToMinor('')).toThrow();
  });
});

// The documented Prisma trap: JSON.stringify throws on BigInt unless db.ts
// patches the prototype. Importing db.ts must make amountMinor serialisable
// as a decimal string, per 00-CONTRACT §7.
describe('BigInt wire format', () => {
  it('serialises BigInt as a decimal string once db.ts is loaded', async () => {
    await import('../src/db.js');
    expect(JSON.stringify({ amountMinor: 50_000_000_000n })).toBe('{"amountMinor":"50000000000"}');
  });
});
