import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { envBool } from '../src/env.js';

// Regression guard. BACKEND-B §B1.2 specifies `z.coerce.boolean()` for
// MOCK_CHAIN / USE_FIXTURES, but that is just Boolean(value): the STRING
// "false" is truthy, so MOCK_CHAIN=false would silently stay ON and the demo
// would hit a mocked chain while claiming to be live. These cases lock in the
// replacement parser.
describe('envBool', () => {
  const parse = (v: string | undefined, fallback = false) =>
    z.object({ FLAG: envBool(fallback) }).parse(v === undefined ? {} : { FLAG: v }).FLAG;

  it('treats "false" as false — the bug z.coerce.boolean() has', () => {
    expect(parse('false')).toBe(false);
    expect(Boolean('false')).toBe(true); // what the spec'd version would do
  });

  it('accepts the spellings people actually write', () => {
    expect(parse('true')).toBe(true);
    expect(parse('1')).toBe(true);
    expect(parse('yes')).toBe(true);
    expect(parse('0')).toBe(false);
    expect(parse('no')).toBe(false);
  });

  it('falls back when the var is absent', () => {
    expect(parse(undefined, true)).toBe(true);
    expect(parse(undefined, false)).toBe(false);
  });

  it('treats an empty var (as in .env.example) as the fallback, not true', () => {
    expect(parse('', false)).toBe(false);
  });

  it('rejects a typo loudly instead of guessing', () => {
    expect(() => z.object({ FLAG: envBool(false) }).parse({ FLAG: 'ture' })).toThrow();
  });
});
