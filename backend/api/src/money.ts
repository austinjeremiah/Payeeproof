/**
 * Stellar assets carry 7 decimals. $5,000.00 is 50_000_000_000 minor units,
 * not 500_000. Getting this wrong by a factor of 100 is the single most likely
 * money bug in the project, so every amount goes through here exactly once.
 */
export const STELLAR_DECIMALS = 7n;
export const SCALE = 10n ** STELLAR_DECIMALS;

/** "5,000.00" | "$5,000.00" | "5000" → 50000000000n */
export function parseAmountToMinor(raw: string): bigint {
  const cleaned = raw.replace(/[^0-9.,-]/g, '').replace(/,/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error(`unparseable amount: ${raw}`);
  }
  const negative = cleaned.startsWith('-');
  const [whole = '0', frac = ''] = cleaned.replace('-', '').split('.');
  const fracPadded = (frac + '0'.repeat(Number(STELLAR_DECIMALS))).slice(0, 7);
  const minor = BigInt(whole) * SCALE + BigInt(fracPadded);
  return negative ? -minor : minor;
}

/** 50000000000n → "5000.0000000" */
export function formatMinor(minor: bigint): string {
  const neg = minor < 0n;
  const v = neg ? -minor : minor;
  const whole = v / SCALE;
  const frac = (v % SCALE).toString().padStart(7, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}

/** 50000000000n → "5,000.00 USDC" for the UI */
export function formatDisplay(minor: bigint, currency = 'USDC'): string {
  const s = formatMinor(minor);
  const [w = '0', f = ''] = s.split('.');
  const sign = w.startsWith('-') ? '-' : '';
  const digits = sign ? w.slice(1) : w;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${grouped}.${f.slice(0, 2)} ${currency}`;
}
