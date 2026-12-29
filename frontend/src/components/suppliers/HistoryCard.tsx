'use client';
import { Card, ErrorState, IconButton, Mono, Skeleton, Timeline, TxLink, type TimelineRow } from '@/components/ui';
import { useAudit } from '@/hooks/queries';
import { useSigner, type Signer } from '@/hooks/signer';
import { actionLabel, changesFor } from '@/lib/audit';
import { formatDayTime, shortAddr, shortWallet } from '@/lib/format';
import { T } from '@/lib/theme';
import type { AuditEntry, Supplier } from '@/types/api';

const LABEL: Record<string, string> = { destination_change_requested: 'Requested', destination_change_approved: 'Approved' };
const approver = ({ actor }: AuditEntry, signer: Signer) => `by ${[shortWallet(actor), signer.tagFor(actor)].filter(Boolean).join(', ')}`;

function toRows(entries: AuditEntry[], supplier: Supplier, signer: Signer): TimelineRow[] {
  return changesFor(entries, supplier).map(({ entry, change }) => ({
    key: entry.id, time: formatDayTime(entry.createdAt), color: T.ink,
    label: LABEL[entry.action] ?? actionLabel(entry.action),
    detail: entry.action === 'destination_change_requested'
      ? <><Mono>{shortAddr(change.oldDestination)}</Mono> → <Mono>{shortAddr(change.newDestination)}</Mono>{change.nonce && ` · nonce ${change.nonce}`}. Signed with the supplier’s ML-DSA-65 key.</>
      : approver(entry, signer),
    right: entry.txHash ? <TxLink hash={entry.txHash} /> : undefined,
  }));
}

const NOTE = { margin: 0, color: T.mute } as const;

export function HistoryCard({ supplier }: { supplier: Supplier }) {
  const { data, error, refetch, isFetching } = useAudit();
  const signer = useSigner();
  const rows = data ? toRows(data.entries, supplier, signer) : [];
  return (
    <Card title="Destination change history" order={3}
      right={<IconButton label="Refresh" icon="refresh" className={isFetching ? 'spin' : undefined} aria-busy={isFetching} onClick={() => void refetch()} />}>
      {!data
        ? error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Skeleton width="60%" />
        : rows.length ? <Timeline rows={rows} />
        : <p style={NOTE}>{supplier.nonce === '0'
          ? 'No changes. The payout address is the one registered.'
          : `The audit trail has no record of this supplier’s changes. The on-chain nonce is ${supplier.nonce}.`}</p>}
    </Card>
  );
}
