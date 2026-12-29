'use client';
import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Amount, Icon, Mono, StatusBadge, Table, type Column } from '@/components/ui';
import { shortAddr, timeAgo } from '@/lib/format';
import { T } from '@/lib/theme';
import type { Invoice, Supplier } from '@/types/api';
import { InvoiceLink, invoiceHref, SupplierName, supplierOf } from './parts';

function PaysTo({ invoice, supplier }: { invoice: Invoice; supplier: Supplier | undefined }) {
  if (!invoice.beneficiary) return <>—</>;
  const wrong = invoice.status === 'BLOCKED' && supplier !== undefined && supplier.payoutDestination !== invoice.beneficiary;
  return (
    <span title={wrong ? `Not ${supplier.legalName}’s registered address` : invoice.beneficiary} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: wrong ? T.redText : undefined, whiteSpace: 'nowrap' }}>
      <Mono>{shortAddr(invoice.beneficiary)}</Mono>
      {wrong && <><Icon name="warn" size={15} /><span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}>Not the registered address</span></>}
    </span>
  );
}

export function InvoiceTable({ rows, suppliers, loading, empty }: { rows: Invoice[]; suppliers: Supplier[] | undefined; loading: boolean; empty: ReactNode }) {
  const router = useRouter();
  const columns: Column<Invoice>[] = [
    { key: 'status', head: 'Status', width: 13, cell: (i) => <StatusBadge status={i.status} /> },
    { key: 'number', head: 'Invoice', width: 16, cell: (i) => <InvoiceLink invoice={i} /> },
    { key: 'supplier', head: 'Supplier', width: 25, cell: (i) => <SupplierName suppliers={suppliers} invoice={i} /> },
    { key: 'amount', head: 'Amount', width: 14, align: 'right', cell: (i) => <span style={{ whiteSpace: 'nowrap' }}><Amount minor={i.amountMinor} currency={i.currency} /></span> },
    { key: 'payee', head: 'Pays to', width: 20, cell: (i) => <PaysTo invoice={i} supplier={supplierOf(suppliers, i)} /> },
    { key: 'uploaded', head: 'Uploaded', width: 12, cell: (i) => <span style={{ color: T.mute, whiteSpace: 'nowrap' }}>{timeAgo(i.createdAt)}</span> },
  ];
  return <Table columns={columns} rows={rows} rowKey={(i) => i.invoiceId} minWidth={820} loading={loading} skeletonRows={6} empty={empty} onRowClick={(i) => router.push(invoiceHref(i))} />;
}
