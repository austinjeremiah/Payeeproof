'use client';
import { Amount, Card, EmptyState, ErrorState, Table, TxLink, type Column } from '@/components/ui';
import { useAudit } from '@/hooks/queries';
import { actionGroup, actionLabel, detail } from '@/lib/audit';
import { formatDayTime } from '@/lib/format';
import type { AuditEntry } from '@/types/api';

const LENDING = ['treasury_supply', 'treasury_withdraw'];

export function ActivityCard({ lendCurrency }: { lendCurrency: string }) {
  const { data, error, refetch } = useAudit();
  const rows = (data?.entries ?? []).filter((e) => actionGroup(e.action) === 'treasury').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const columns: Column<AuditEntry>[] = [
    { key: 'kind', head: 'Kind', width: 34, cell: (e) => actionLabel(e.action) },
    { key: 'amount', head: 'Amount', width: 22, align: 'right', cell: (e) => <Amount minor={detail(e, 'amountMinor')} currency={detail(e, 'currency') ?? (LENDING.includes(e.action) ? lendCurrency : 'USDC')} /> },
    { key: 'when', head: 'When', width: 22, cell: (e) => formatDayTime(e.createdAt) },
    { key: 'tx', head: 'Transaction', width: 22, cell: (e) => <TxLink hash={e.txHash} /> },
  ];
  return (
    <Card title="Treasury activity" order={4} pad="0 8px 8px">
      {!data && error ? <ErrorState error={error} onRetry={() => void refetch()} /> : (
        <Table columns={columns} rows={rows} rowKey={(e) => e.id} minWidth={600} loading={!data} skeletonRows={2}
          empty={<EmptyState icon="bank" title="No treasury activity yet" body="Supplies, withdrawals and cross-chain mints appear here." />} />
      )}
    </Card>
  );
}
