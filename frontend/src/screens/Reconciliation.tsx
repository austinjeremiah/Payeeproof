'use client';
import { useMemo, useState } from 'react';
import { exportCsv } from '@/components/reconciliation/data';
import { ReconTable } from '@/components/reconciliation/ReconTable';
import { Summary } from '@/components/reconciliation/Summary';
import { Button, EmptyState, ErrorState, PageHeader, Panel, PILL_SELECT } from '@/components/ui';
import { useInvoices, useReconciliation } from '@/hooks/queries';
import { T } from '@/lib/theme';

const RANGES = [['all', 'All time'], ['30d', 'Last 30 days'], ['quarter', 'This quarter'], ['7d', 'Last 7 days']] as const;
type Range = (typeof RANGES)[number][0];
const PAGE = 7;

/** Start of the range, rounded to local midnight so the query key stays put. */
function rangeStart(range: Range): string | undefined {
  if (range === 'all') return undefined;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (range === 'quarter') d.setMonth(d.getMonth() - (d.getMonth() % 3), 1);
  else d.setDate(d.getDate() - (range === '7d' ? 7 : 30));
  return d.toISOString();
}

export function Reconciliation() {
  const [range, setRange] = useState<Range>('all');
  const [all, setAll] = useState(false);
  const from = useMemo(() => rangeStart(range), [range]);
  const { data, error, refetch } = useReconciliation(from);
  const invoices = useInvoices().data?.items;

  // Rows carry no date, so the upload time comes from the invoice list.
  const { rows, since } = useMemo(() => {
    const at = new Map(invoices?.map((i) => [i.invoiceId, i.createdAt]));
    const sorted = [...(data?.rows ?? [])].sort((a, b) => (at.get(b.invoiceId) ?? '').localeCompare(at.get(a.invoiceId) ?? ''));
    const dates = sorted.flatMap((r) => at.get(r.invoiceId) ?? []).sort();
    return { rows: sorted, since: dates[0] ?? null };
  }, [data, invoices]);
  const shown = all ? rows : rows.slice(0, PAGE);

  return (
    <>
      <PageHeader title="Reconciliation" sub="What the document said, what the registry said, what the ledger did" cta={<>
        <select aria-label="Date range" value={range} onChange={(e) => { setRange(e.target.value as Range); setAll(false); }} style={PILL_SELECT}>
          {RANGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <Button kind="white" icon="down" disabledReason={rows.length ? null : 'There is nothing to export.'} onClick={() => exportCsv(rows)}>Export CSV</Button>
      </>} />
      {!data && error && <ErrorState error={error} onRetry={() => void refetch()} />}
      <Summary data={data} since={since} failed={Boolean(error)} />
      {(data || !error) && (
        <Panel order={2}>
          {data && !rows.length ? (
            range === 'all' ? (
              <EmptyState icon="scale" title="Nothing to reconcile yet" body="Upload an invoice and it appears here with what the registry and ledger say.">
                <Button href="/invoices">Go to invoices</Button>
              </EmptyState>
            ) : (
              <EmptyState icon="scale" title="No invoices in this range" body="Try a longer period.">
                <Button onClick={() => setRange('all')}>Show all time</Button>
              </EmptyState>
            )
          ) : <ReconTable rows={shown} loading={!data} />}
        </Panel>
      )}
      {rows.length > 0 && (
        <p style={{ margin: '-8px 0 0', fontSize: 14, color: T.mute, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          Showing {shown.length} of {rows.length}
          {rows.length > PAGE && <Button kind="white" style={{ minHeight: 32, fontSize: 13 }} aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'Show all'}</Button>}
        </p>
      )}
    </>
  );
}
