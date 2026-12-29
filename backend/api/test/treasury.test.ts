import { describe, expect, it } from 'vitest';
import { supplyRate, type Reserve } from '../src/services/treasury.js';

// Half the pool is lent out, which is exactly the target.
const reserve = (borrowed: bigint): Reserve => ({
  config: { index: 0, util: 5_000_000, r_base: 100_000, r_one: 400_000, r_two: 2_000_000, r_three: 10_000_000 },
  data: { b_rate: 1n, b_supply: 100n, d_rate: 1n, d_supply: borrowed, ir_mod: 10_000_000n },
});

describe('what lending to Blend earns', () => {
  it('is nothing when nobody borrows', () => {
    expect(supplyRate(reserve(0n), 0)).toBe(0);
  });

  it('is the borrowers interest, shared over everything supplied', () => {
    // borrowers pay 1% + 4% = 5%, on half of the money
    expect(supplyRate(reserve(50n), 0)).toBeCloseTo(0.025);
    // minus the 10% that goes to the backstop
    expect(supplyRate(reserve(50n), 1_000_000)).toBeCloseTo(0.0225);
  });

  it('rises steeply above the target', () => {
    // 95% borrowed: 1% + 4% + 20%
    expect(supplyRate(reserve(95n), 0)).toBeCloseTo(0.25 * 0.95);
  });
});
