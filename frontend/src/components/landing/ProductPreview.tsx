'use client';
import { Suspense } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppShell } from '@/components/layout/AppShell';
import { LiveContext } from '@/lib/query-context';
import { seedQueries } from '@/mocks/seed';
import { InvoiceDetail } from '@/screens/InvoiceDetail';
import { Overview } from '@/screens/Overview';
import { SupplierDetail } from '@/screens/SupplierDetail';

/** One pre-filled cache for the three screens, built the first time the preview renders (browser only). */
function createPreview() {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, gcTime: Infinity, retry: false } } });
  return { qc, ...seedQueries(qc) };
}
let preview: ReturnType<typeof createPreview> | undefined;

export function ProductPreview({ screen }: { screen: 'overview' | 'invoice' | 'supplier' }) {
  const { qc, blockedId, supplierId } = (preview ??= createPreview());
  const [active, page] = {
    overview: ['/overview', <Overview key="o" />],
    invoice: ['/invoices', <InvoiceDetail key="i" invoiceId={blockedId} />],
    supplier: ['/suppliers', <SupplierDetail key="s" supplierId={supplierId} />],
  }[screen] as [string, React.ReactNode];
  return (
    <QueryClientProvider client={qc}>
      <LiveContext.Provider value={false}>
        <Suspense><AppShell active={active}>{page}</AppShell></Suspense>
      </LiveContext.Provider>
    </QueryClientProvider>
  );
}
