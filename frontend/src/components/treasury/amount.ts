import { formatAmount } from '@/lib/format';

/** "50001000000" → "5000.10": no separators, at least 2 decimals, nothing truncated. For inputs and CSV. */
export const plainAmount = (minor: string | bigint | null | undefined) =>
  minor === null || minor === undefined || minor === '' ? '' : formatAmount(minor, 7).replace(/,/g, '').replace(/(\.\d\d\d*?)0+$/, '$1');
