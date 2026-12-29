'use client';
import { Amount, Card, EmptyState, ErrorState, Mono, Table, TxLink, type Column } from '@/components/ui';
import { useAudit } from '@/hooks/queries';
import { detail } from '@/lib/audit';
import { shortAddr, timeAgo } from '@/lib/format';
import type { AuditEntry } from '@/types/api';
import { protocolOf } from './protocol';

const columns: Column<AuditEntry>[] = [
  { key: 'protocol', head: 'Protocol', width: 20, cell: (e) => protocolOf(detail(e, 'protocol') ?? '—').short },
  { key: 'payer', head: 'Payer', width: 30, cell: (e) => <Mono>{shortAddr(detail(e, 'payer') ?? e.actor)}</Mono> },
  { key: 'amount', head: 'Amount', width: 20, align: 'right', cell: (e) => <Amount minor={detail(e, 'amountMinor')} /> },
  { key: 'when', head: 'When', width: 14, cell: (e) => timeAgo(e.createdAt) },
  { key: 'tx', head: 'Transaction', width: 16, cell: (e) => <TxLink hash={e.txHash} /> },
];

export function PaymentsCard() {
  const { data, error, refetch } = useAudit();
  const rows = (data?.entries ?? []).filter((e) => e.action === 'agent_payment').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <Card title="Agent payments received" order={3} pad="0 8px 8px">
      {!data && error ? <ErrorState error={error} onRetry={() => void refetch()} /> : (
        <Table columns={columns} rows={rows} rowKey={(e) => e.id} minWidth={640} loading={!data} skeletonRows={2}
          empty={<EmptyState icon="bot" title="No agent payments yet" body="Run an agent request above and the payment appears here." />} />
      )}
    </Card>
  );
}
