import type { Metadata } from 'next';
import { InvoiceDetail } from '@/screens/InvoiceDetail';

export const metadata: Metadata = { title: 'Invoice' };
export default async function Page({ params }: { params: Promise<{ invoiceId: string }> }) {
  const { invoiceId } = await params;
  // Keyed so an open dialog or an old error never carries over to another invoice.
  return <InvoiceDetail key={invoiceId} invoiceId={invoiceId} />;
}
