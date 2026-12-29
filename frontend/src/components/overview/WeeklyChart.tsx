import { Card, Dot, Skeleton } from '@/components/ui';
import { formatAmount, formatDay, minorToNumber } from '@/lib/format';
import { T } from '@/lib/theme';
import type { Invoice } from '@/types/api';

const UP = 250, DOWN = 190, WEEKS = 7;
const stripes = (c: string) => `repeating-linear-gradient(90deg,${c} 0 5px,rgba(255,255,255,.55) 5px 6px)`;
const mondayOf = (d: Date, weeksBack = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7) - 7 * weeksBack);

interface Week { label: string; settled: bigint; blocked: bigint }
function weekly(invoices: Invoice[], now = new Date()): Week[] {
  const starts = Array.from({ length: WEEKS }, (_, i) => mondayOf(now, WEEKS - 1 - i));
  const weeks = starts.map((d) => ({ label: formatDay(d.toISOString()), settled: 0n, blocked: 0n }));
  for (const i of invoices) {
    const at = mondayOf(new Date(i.createdAt)).getTime();
    const w = weeks[starts.findIndex((s) => s.getTime() === at)];
    if (!w || (i.currency ?? 'USDC') !== 'USDC') continue;
    if (i.status === 'SETTLED') w.settled += BigInt(i.amountMinor ?? 0);
    if (i.status === 'BLOCKED') w.blocked += BigInt(i.amountMinor ?? 0);
  }
  return weeks;
}

/** One scale for both directions, rounded up to a clean figure, that keeps the lower half inside its box. */
function scaleFor(weeks: Week[]) {
  const max = Math.max(0, ...weeks.flatMap((w) => [minorToNumber(w.settled), (minorToNumber(w.blocked) * UP) / DOWN]));
  if (max <= 0) return 0;
  const step = 10 ** Math.floor(Math.log10(max));
  return Math.ceil(max / step) * step;
}

function Column({ week, index, scale }: { week: Week; index: number; scale: number }) {
  const height = (v: bigint) => (scale && v > 0n ? Math.max(2, Math.round((minorToNumber(v) / scale) * UP)) : 0);
  const current = index === WEEKS - 1;
  const text = [week.settled ? `${formatAmount(week.settled)} USDC settled` : '', week.blocked ? `${formatAmount(week.blocked)} USDC blocked` : ''].filter(Boolean).join(' · ') || 'No payments';
  const bar = { animationDelay: `${300 + index * 80}ms`, width: '100%' };
  return (
    <div className="col" tabIndex={0} role="img" aria-label={`Week of ${week.label}: ${text}`} style={{ flex: '1 1 0', minWidth: 0, position: 'relative', display: 'flex', flexDirection: 'column', borderRadius: 8 }}>
      <span className="tip" style={{ position: 'absolute', ...(index > 3 ? { right: 0 } : { left: 0 }), top: Math.max(UP - height(week.settled) - 40, 0), zIndex: 3, background: T.ink, color: T.white, fontSize: 12.5, padding: '7px 12px', borderRadius: 999, whiteSpace: 'nowrap', pointerEvents: 'none' }}>{text}</span>
      <div style={{ height: UP, display: 'flex', alignItems: 'flex-end' }}>
        <div className="gy" style={{ ...bar, transformOrigin: 'bottom', height: height(week.settled), borderRadius: '4px 4px 0 0', background: stripes('#8A8783') }} />
      </div>
      <span style={{ height: 38, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12.5, whiteSpace: 'nowrap', color: current ? T.ink : T.mute, fontWeight: current ? 600 : 400 }}>{week.label}</span>
      <div style={{ height: DOWN }}>
        <div className="gy" style={{ ...bar, transformOrigin: 'top', height: height(week.blocked), borderRadius: '0 0 4px 4px', background: stripes(T.red) }} />
      </div>
    </div>
  );
}

const CAPTION = { margin: 0, fontSize: 13.5, color: T.mute } as const;

export function WeeklyChart({ invoices }: { invoices: Invoice[] | undefined }) {
  const weeks = weekly(invoices ?? []), scale = scaleFor(weeks);
  const settled = weeks.reduce((n, w) => n + w.settled, 0n);
  const total = (v: bigint) => (invoices ? formatAmount(v) : <Skeleton width={170} height={30} />);
  return (
    <Card order={1} title="Settled and blocked" style={{ flex: '1 1 400px' }} right={<span style={{ fontSize: 13, padding: '7px 14px', borderRadius: 999, background: T.raise }}>By week</span>}>
      <p style={CAPTION}>Settled since {weeks[0].label}, USDC</p>
      <Dot size={34}>{total(settled)}</Dot>
      <div style={{ display: 'flex', gap: 2, margin: '22px 0 14px' }}>
        {weeks.map((w, i) => <Column key={w.label} week={w} index={i} scale={scale} />)}
      </div>
      <p style={CAPTION}>Blocked this week, USDC</p>
      <Dot size={34} color={T.redText}>{total(weeks[WEEKS - 1].blocked)}</Dot>
    </Card>
  );
}
