import Link from 'next/link';
import { T } from '@/lib/theme';
import type { Invoice, Supplier } from '@/types/api';

export const invoiceHref = (i: Pick<Invoice, 'invoiceId'>) => `/invoices/${i.invoiceId}`;

export const newestFirst = (xs: Invoice[]) => [...xs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

export const supplierOf = (suppliers: Supplier[] | undefined, i: Pick<Invoice, 'supplierId'>) =>
  suppliers?.find((s) => s.supplierId === i.supplierId);

/** The file name stands in until the number has been extracted. */
export const InvoiceLink = ({ invoice }: { invoice: Invoice }) => (
  <Link href={invoiceHref(invoice)} style={{ color: T.ink, fontWeight: 600, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
    {invoice.invoiceNumber ?? invoice.fileName}
  </Link>
);

export function SupplierName({ suppliers, invoice }: { suppliers: Supplier[] | undefined; invoice: Invoice }) {
  const s = supplierOf(suppliers, invoice);
  return s ? <>{s.legalName}</> : <span style={{ color: T.mute }}>{invoice.supplierId && !suppliers ? '—' : 'Not matched'}</span>;
}
