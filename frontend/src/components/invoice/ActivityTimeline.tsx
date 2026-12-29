import { Card, ErrorState, Skeleton, Timeline, TxLink, type TimelineRow } from '@/components/ui';
import { useSigner, type Signer } from '@/hooks/signer';
import { actionLabel, actionTone, blockingCount, detail } from '@/lib/audit';
import { formatAmount, formatPercent, formatTime, plural, shortWallet } from '@/lib/format';
import { T } from '@/lib/theme';
import type { AuditEntry, InvoiceDetail } from '@/types/api';

const LABEL: Record<string, string> = {
  invoice_uploaded: 'Uploaded', invoice_screened: 'Screened', invoice_approved: 'Approved', payment_settled: 'Settled', invoice_settled: 'Settled',
};

function describe(e: AuditEntry, invoice: InvoiceDetail, signer: Signer): string {
  switch (e.action) {
    case 'invoice_uploaded': return detail(e, 'fileName') ?? invoice.fileName;
    case 'text_extracted': {
      const chars = detail(e, 'characters');
      return [detail(e, 'engine'), chars && `${Number(chars).toLocaleString('en-GB')} characters`].filter(Boolean).join(' · ');
    }
    case 'invoice_extracted': {
      const confidence = detail(e, 'confidence');
      return [detail(e, 'engine'), confidence && `${formatPercent(Number(confidence), 0)} confidence`].filter(Boolean).join(' · ');
    }
    case 'invoice_screened': {
      const blocking = blockingCount(e);
      if (blocking) return plural(blocking, 'blocking finding');
      return detail(e, 'status') === 'BLOCKED' ? 'Blocked' : 'Pays the authorised address';
    }
    case 'invoice_approved': return [shortWallet(e.actor), signer.tagFor(e.actor)].filter(Boolean).join(', ');
    case 'payment_settled':
    case 'invoice_settled':
      return `${formatAmount(detail(e, 'amountMinor') ?? invoice.amountMinor)} ${detail(e, 'currency') ?? invoice.currency ?? 'USDC'}`;
    default: return detail(e, 'reason') ?? '';
  }
}

export function ActivityTimeline({ invoice, entries, error, onRetry, reading }: {
  invoice: InvoiceDetail; entries: AuditEntry[] | undefined; error: unknown; onRetry: () => void; /** the live step label while the pipeline runs */ reading: string | null;
}) {
  const signer = useSigner();
  const rows: TimelineRow[] = [...(entries ?? [])]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((e) => ({
      key: e.id, time: formatTime(e.createdAt), color: actionTone(e), label: LABEL[e.action] ?? actionLabel(e.action),
      detail: describe(e, invoice, signer), right: e.txHash ? <TxLink hash={e.txHash} /> : undefined,
    }));
  if (entries && reading) {
    const last = entries.reduce((at, e) => (e.createdAt > at ? e.createdAt : at), invoice.createdAt);
    rows.push({ key: 'live', time: formatTime(last), color: T.ink, label: 'Reading', detail: reading });
  }
  return (
    <Card order={4} title="Timeline" pad="4px 22px 18px">
      {entries
        ? rows.length ? <Timeline rows={rows} /> : <p style={{ margin: 0, color: T.mute }}>No activity recorded yet.</p>
        : error ? <ErrorState error={error} onRetry={onRetry} />
          : <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '8px 0' }}>{['70%', '60%', '80%'].map((w) => <Skeleton key={w} width={w} />)}</div>}
    </Card>
  );
}
