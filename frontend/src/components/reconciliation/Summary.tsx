import { DotRow, Skeleton, Stat, StatStrip } from '@/components/ui';
import { formatAmount, formatDay, plural } from '@/lib/format';
import { T } from '@/lib/theme';
import type { Reconciliation } from '@/types/api';
import { totals } from './data';

const DOTS = 7;

export function Summary({ data, since, failed }: { data: Reconciliation | undefined; since: string | null; failed: boolean }) {
  const s = data?.summary, rows = data?.rows ?? [];
  const value = (v: string | number | undefined) => v ?? (failed ? '—' : <Skeleton width={90} height={32} />);
  const n = Math.min(DOTS, rows.length), bad = Math.min(n, s?.blocked ?? 0);
  return (
    <StatStrip order={1}>
      <Stat big label="Value protected" value={value(s && `$${formatAmount(s.valueProtectedMinor)}`)}
        sub={s && `${plural(s.blocked, 'payment')} stopped`} subColor={T.greenText}
        spark={n > 0 && <DotRow dots={Array.from({ length: n }, (_, i) => (i >= n - bad ? { r: 8, color: T.red } : { r: 3, color: T.faint }))} />} />
      <Stat label="Invoices" value={value(s?.total)} sub={since ? `Since ${formatDay(since)}` : data && !rows.length ? 'None yet' : undefined} />
      <Stat label="Settled" value={value(s?.settled)} subColor={T.greenText}
        sub={data && totals(rows.filter((r) => r.ledgerDid.settled).map((r) => ({ minor: r.ledgerDid.amountMinor, currency: r.documentSays.currency })))} />
      <Stat label="Blocked" value={value(s?.blocked)} subColor={T.redText}
        sub={data && totals(rows.filter((r) => r.status === 'BLOCKED').map((r) => ({ minor: r.documentSays.amountMinor, currency: r.documentSays.currency })))} />
    </StatStrip>
  );
}
