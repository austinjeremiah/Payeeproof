'use client';
import Link from 'next/link';
import { Amount, Button, Card, EmptyState, ErrorState, Mono, StatusBadge, Table, type Column } from '@/components/ui';
import { useInvoices } from '@/hooks/queries';
import { shortAddr, timeAgo } from '@/lib/format';
import { T } from '@/lib/theme';
import type { Invoice, Supplier } from '@/types/api';

export function InvoicesCard({ supplier }: { supplier: Supplier }) {
  const { data, error, refetch } = useInvoices();
  const rows = (data?.items ?? []).filter((i) => i.supplierId === supplier.supplierId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const columns: Column<Invoice>[] = [
    { key: 'status', head: 'Status', width: 18, cell: (i) => <StatusBadge status={i.status} /> },
    { key: 'invoice', head: 'Invoice', width: 22, cell: (i) => <Link href={`/invoices/${i.invoiceId}`} style={{ color: T.ink, fontWeight: 600 }}>{i.invoiceNumber ?? i.fileName}</Link> },
    { key: 'amount', head: 'Amount', width: 20, align: 'right', cell: (i) => <Amount minor={i.amountMinor} currency={i.currency} /> },
    { key: 'pays', head: 'Pays to', width: 24, cell: (i) => (i.beneficiary && i.beneficiary !== supplier.payoutDestination
      ? <span title="Differs from the registered payout address."><Mono color={T.redText}>{shortAddr(i.beneficiary)}</Mono></span>
      : <Mono color={T.ink}>{shortAddr(i.beneficiary)}</Mono>) },
    { key: 'uploaded', head: 'Uploaded', width: 16, cell: (i) => timeAgo(i.createdAt) },
  ];
  return (
    <Card title="Invoices" order={4} pad="0 8px 8px">
      {!data && error ? <div style={{ padding: 14 }}><ErrorState error={error} onRetry={() => void refetch()} /></div> : (
        <Table columns={columns} rows={rows} rowKey={(i) => i.invoiceId} minWidth={640} loading={!data} skeletonRows={3}
          empty={<EmptyState title="No invoices yet" body="Invoices matched to this supplier appear here."><Button kind="ghost" href="/invoices">Go to invoices</Button></EmptyState>} />
      )}
    </Card>
  );
}
