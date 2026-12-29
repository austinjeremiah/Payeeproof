'use client';
import { useRouter } from 'next/navigation';
import { Amount, Button, Card, StatusBadge, Table, type Column } from '@/components/ui';
import { InvoiceLink, invoiceHref, newestFirst, SupplierName } from '@/components/invoices/parts';
import type { Invoice, Supplier } from '@/types/api';

export function RecentInvoices({ invoices, suppliers }: { invoices: Invoice[] | undefined; suppliers: Supplier[] | undefined }) {
  const router = useRouter();
  const columns: Column<Invoice>[] = [
    { key: 'status', head: 'Status', width: 18, cell: (i) => <StatusBadge status={i.status} /> },
    { key: 'number', head: 'Invoice', width: 24, cell: (i) => <InvoiceLink invoice={i} /> },
    { key: 'supplier', head: 'Supplier', width: 34, cell: (i) => <SupplierName suppliers={suppliers} invoice={i} /> },
    { key: 'amount', head: 'Amount', width: 24, align: 'right', cell: (i) => <span style={{ whiteSpace: 'nowrap' }}><Amount minor={i.amountMinor} currency={i.currency} /></span> },
  ];
  return (
    <Card order={5} title="Recent invoices" style={{ flex: 1 }} pad="0 8px 8px" right={<Button kind="link" href="/invoices">View all</Button>}>
      <Table columns={columns} rows={newestFirst(invoices ?? []).slice(0, 5)} rowKey={(i) => i.invoiceId} minWidth={560} loading={!invoices} onRowClick={(i) => router.push(invoiceHref(i))} />
    </Card>
  );
}
