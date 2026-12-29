'use client';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Button, EmptyState, ErrorState, PageHeader, Panel } from '@/components/ui';
import { InvoiceTable } from '@/components/invoices/InvoiceTable';
import { newestFirst } from '@/components/invoices/parts';
import { useSample } from '@/components/invoices/sample';
import { UploadDialog } from '@/components/invoices/UploadDialog';
import { useUploadAndOpen } from '@/components/invoices/useUploadAndOpen';
import { useInvoices, useSuppliers } from '@/hooks/queries';
import { useLive } from '@/lib/query-context';
import { T } from '@/lib/theme';
import type { InvoiceStatus } from '@/types/api';

interface Tab { id: string; label: string; statuses?: InvoiceStatus[]; empty?: string }
const TABS: Tab[] = [
  { id: 'all', label: 'All' },
  { id: 'attention', label: 'Needs attention', statuses: ['BLOCKED', 'EXTRACTION_FAILED', 'SETTLEMENT_FAILED'], empty: 'Nothing needs attention.' },
  { id: 'approval', label: 'Awaiting approval', statuses: ['VERIFIED'], empty: 'Nothing is waiting for approval.' },
  { id: 'settled', label: 'Settled', statuses: ['SETTLED'], empty: 'No payments have settled yet.' },
];

/** Shallow URL update: Next keeps useSearchParams in step without a navigation. */
function setParam(key: string, value: string | null) {
  const url = new URL(window.location.href);
  if (value === null) url.searchParams.delete(key); else url.searchParams.set(key, value);
  window.history.replaceState(null, '', url);
}
const openUpload = () => setParam('upload', '1');
const closeUpload = () => setParam('upload', null);

function NoInvoices() {
  const sample = useUploadAndOpen();
  const loadSample = useSample();
  return (
    <EmptyState title="No invoices yet" body="Upload a supplier invoice to see the screening pipeline run.">
      <Button icon="up" onClick={openUpload}>Upload invoice</Button>
      <Button kind="link" busy={sample.busy ? 'Uploading the sample…' : null} onClick={() => void sample.run(loadSample())}>Use a sample invoice</Button>
      {sample.error !== null && <ErrorState error={sample.error} />}
    </EmptyState>
  );
}

function InvoicesView() {
  const params = useSearchParams();
  const live = useLive();
  const invoices = useInvoices(), suppliers = useSuppliers();
  const tab = TABS.find((t) => t.id === params.get('tab')) ?? TABS[0];
  const all = newestFirst(invoices.data?.items ?? []);
  const inTab = (t: Tab) => (t.statuses ? all.filter((i) => t.statuses!.includes(i.status)) : all);
  const invoicesError = invoices.error, suppliersError = suppliers.error;
  const failed = invoicesError ?? suppliersError;

  const empty = all.length === 0 ? <NoInvoices /> : (
    <EmptyState icon={tab.id === 'attention' ? 'check' : 'file'} title={tab.empty ?? ''}>
      <Button kind="ghost" onClick={() => setParam('tab', null)}>View all invoices</Button>
    </EmptyState>
  );

  return (
    <>
      <PageHeader title="Invoices" sub="Uploaded documents and their screening status" cta={<Button icon="up" onClick={openUpload}>Upload invoice</Button>} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {TABS.map((t) => {
          const on = t === tab, n = inTab(t).length;
          return (
            <button key={t.id} type="button" aria-pressed={on} onClick={() => setParam('tab', t.id === 'all' ? null : t.id)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 44, padding: '0 18px', border: 0, borderRadius: 999, background: on ? T.card : 'transparent', color: on ? T.ink : T.mute, fontSize: 14, fontWeight: 500 }}>
              {t.label}{invoices.data ? ` (${n})` : ''}
              {t.id === 'attention' && n > 0 && <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', background: T.amber }} />}
            </button>
          );
        })}
      </div>
      {failed && <ErrorState error={failed} onRetry={() => { void invoices.refetch(); void suppliers.refetch(); }} />}
      {!invoicesError && (
        <Panel order={1}>
          <InvoiceTable rows={inTab(tab)} suppliers={suppliers.data?.items} loading={!invoices.data} empty={empty} />
        </Panel>
      )}
      {live && params.get('upload') === '1' && <UploadDialog onClose={closeUpload} beforeOpen={closeUpload} />}
    </>
  );
}

export function Invoices() {
  // useSearchParams needs a boundary for static prerendering.
  return <Suspense fallback={<PageHeader title="Invoices" sub="Uploaded documents and their screening status" />}><InvoicesView /></Suspense>;
}
