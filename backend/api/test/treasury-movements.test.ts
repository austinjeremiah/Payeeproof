import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MOVEMENT_KINDS } from '../src/services/treasury.js';

/**
 * Yield is not measured, it is inferred: the Blend position's value minus the
 * principal we recorded putting in. principal() sums TreasuryEvent rows whose
 * `kind` is in MOVEMENT_KINDS, so a movement filed under any other kind does
 * not merely go uncounted — the gap it leaves is reported to the user as
 * earnings.
 *
 * That happened. The treasury agent marked its own sweep by renaming the row
 * to `autopilot_supply`, which dropped 8,978 XLM of principal out of the sum,
 * and /treasury then reported 8,979 XLM of yield on a position that had
 * earned about one. Whose movement it is belongs in `meta`; `kind` says what
 * the movement was.
 */

const here = dirname(fileURLToPath(import.meta.url));
const source = (p: string) => readFileSync(resolve(here, '..', 'src', p), 'utf8');

describe('treasury movements', () => {
  it('counts the three kinds that move principal', () => {
    expect([...MOVEMENT_KINDS].sort()).toEqual(['opening', 'supply', 'withdraw']);
  });

  it('never lets the treasury agent rewrite a movement kind', () => {
    const agent = source('services/treasury-agent.ts');
    // Matching `kind` inside a `data:` object only. Selecting rows BY kind is
    // a read and perfectly fine; writing one is what cost us the principal.
    const written = [...agent.matchAll(/\bdata:\s*\{([^}]*)\}/g)].map((m) => m[1] ?? '');
    expect(written.filter((d) => /\bkind:/.test(d))).toEqual([]);
    // And the guard has to be looking at something.
    expect(written.length).toBeGreaterThan(0);
  });

  it('records the actor in meta instead', () => {
    expect(source('services/treasury-agent.ts')).toContain("by: 'autopilot'");
  });
});
