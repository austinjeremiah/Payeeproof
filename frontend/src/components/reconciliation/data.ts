import { plainAmount } from '@/components/treasury/amount';
import { saveCsv } from '@/lib/download';
import { formatAmount, sumMinor } from '@/lib/format';
import type { ReconRow } from '@/types/api';

export type Match = 'match' | 'blocked' | 'failed' | 'mismatch' | 'inflight';
export const MATCH_LABEL: Record<Match, string> = { match: 'Match', blocked: 'Blocked', failed: 'Failed', mismatch: 'Mismatch', inflight: 'In flight' };

export function matchOf(r: ReconRow): Match {
  if (r.status === 'BLOCKED') return 'blocked';
  if (r.status === 'SETTLEMENT_FAILED' || r.status === 'EXTRACTION_FAILED') return 'failed';
  if (r.status === 'SETTLED') return r.matched ? 'match' : 'mismatch';
  return 'inflight';
}
export const paysElsewhere = (r: ReconRow) =>
  Boolean(r.documentSays.beneficiary && r.registrySays.destination && r.documentSays.beneficiary !== r.registrySays.destination);

/** "21,764.25 USDC". Currencies are never added together. */
export function totals(items: { minor: string | null; currency: string | null }[]): string {
  if (!items.length) return `${formatAmount('0')} USDC`;
  const currencies = [...new Set(items.map((i) => i.currency ?? 'USDC'))];
  return currencies.map((c) => `${formatAmount(sumMinor(items.filter((i) => (i.currency ?? 'USDC') === c).map((i) => i.minor)))} ${c}`).join(' + ');
}

export function exportCsv(rows: ReconRow[]) {
  saveCsv([
    ['Invoice', 'Supplier', 'Document amount', 'Currency', 'Document pays to', 'Registry destination', 'Registry status', 'Ledger amount', 'Transaction', 'Invoice status', 'Blocking findings', 'Match'],
    ...rows.map((r) => [
      r.invoiceNumber, r.supplier, plainAmount(r.documentSays.amountMinor), r.documentSays.currency, r.documentSays.beneficiary,
      r.registrySays.destination, r.registrySays.status, plainAmount(r.ledgerDid.amountMinor), r.ledgerDid.txHash, r.status,
      r.blockingFindings.join(' '), MATCH_LABEL[matchOf(r)],
    ]),
  ], 'reconciliation.csv');
}
