'use client';
import { DotRow, Skeleton, Stat, StatStrip } from '@/components/ui';
import { newestFirst } from '@/components/invoices/parts';
import { formatAmount, plural, sumMinor } from '@/lib/format';
import { useLive } from '@/lib/query-context';
import { T } from '@/lib/theme';
import type { Invoice, Reconciliation, Supplier } from '@/types/api';
import { useCountUp } from './hooks';

/** The seven latest invoices, oldest first; stopped ones stand out. */
const dotsFor = (invoices: Invoice[]) => newestFirst(invoices).slice(0, 7).reverse()
  .map((i) => (i.status === 'BLOCKED' ? { r: 8, color: T.red } : { r: 3, color: T.faint }));

export function SummaryStats({ invoices, suppliers, summary }: { invoices: Invoice[] | undefined; suppliers: Supplier[] | undefined; summary: Reconciliation['summary'] | undefined }) {
  const live = useLive();
  const value = useCountUp(summary ? BigInt(summary.valueProtectedMinor) : null, live);
  const waiting = invoices?.filter((i) => i.status === 'VERIFIED');
  const waitingSum = sumMinor(waiting?.filter((i) => (i.currency ?? 'USDC') === 'USDC').map((i) => i.amountMinor) ?? []);
  const active = suppliers?.filter((s) => s.status === 'ACTIVE').length;
  const pending = suppliers?.filter((s) => s.status === 'PENDING').length;
  const dash = (loaded: unknown, v: number | undefined) => (loaded ? v : <Skeleton width={48} height={34} />);
  return (
    <StatStrip order={3}>
      <Stat big label="Value protected" value={value === null ? <Skeleton width={180} height={34} /> : `$${formatAmount(value)}`}
        sub={summary && (summary.blocked ? `${plural(summary.blocked, 'payment')} stopped` : 'No payments stopped yet')} subColor={summary?.blocked ? T.greenText : T.mute}
        spark={invoices && <DotRow dots={dotsFor(invoices)} />} />
      <Stat label="Payments blocked" value={dash(summary, summary?.blocked)}
        sub={summary && (summary.blocked ? 'Needs your review' : 'Nothing to review')} subColor={summary?.blocked ? T.redText : T.mute} />
      <Stat label="Active suppliers" value={dash(suppliers, active)} sub={suppliers && (pending ? `${pending} more pending` : 'None pending')} />
      <Stat label="Awaiting approval" value={dash(invoices, waiting?.length)}
        sub={waiting && (waiting.length ? `${formatAmount(waitingSum)} USDC` : 'Nothing waiting')} subColor={waiting?.length ? T.amberText : T.mute} />
    </StatStrip>
  );
}
