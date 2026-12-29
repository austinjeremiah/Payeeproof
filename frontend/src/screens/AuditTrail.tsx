'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo } from 'react';
import { AUDIT_PANEL, AuditList, type Names } from '@/components/audit/AuditList';
import { Button, EmptyState, ErrorState, PageHeader, PILL_SELECT, Skeleton } from '@/components/ui';
import { useAudit, useInvoices, useSuppliers } from '@/hooks/queries';
import { actionGroup, invoiceIdOf, type AuditGroup } from '@/lib/audit';
import { saveJson } from '@/lib/download';
import { formatDay, plural } from '@/lib/format';
import { T } from '@/lib/theme';
import type { Invoice } from '@/types/api';

const GROUPS: [AuditGroup, string][] = [
  ['payments', 'Payments'], ['approvals', 'Approvals'], ['changes', 'Destination changes'], ['screening', 'Screening'],
  ['suppliers', 'Suppliers'], ['treasury', 'Treasury'], ['agents', 'Agents'],
];
const nameOf = (i: Invoice) => i.invoiceNumber ?? i.fileName;
/** The end of a file name is what tells a revision from the original. */
const shortFile = (f: string) => (f.length > 14 ? `…${f.slice(-11)}` : f);

/** One option per invoice; a repeated number gets its file name (or date) so the two can be told apart. */
function invoiceOptions(invoices: Invoice[]) {
  return invoices.map((i) => {
    const twins = invoices.filter((x) => x.invoiceId !== i.invoiceId && nameOf(x) === nameOf(i));
    if (!twins.length) return { id: i.invoiceId, label: nameOf(i) };
    const extra = twins.some((x) => x.fileName === i.fileName) ? formatDay(i.createdAt) : shortFile(i.fileName);
    return { id: i.invoiceId, label: `${nameOf(i)} · ${extra}` };
  });
}

export function AuditTrail() {
  const router = useRouter();
  const params = useSearchParams();
  const action = GROUPS.find(([g]) => g === params.get('action'))?.[0] ?? '';
  const invoiceId = params.get('invoiceId') ?? '';
  const { data, error, refetch } = useAudit();
  const invoices = useInvoices().data?.items;
  const suppliers = useSuppliers().data?.items;

  const options = useMemo(() => invoiceOptions(invoices ?? []), [invoices]);
  const names = useMemo<Names>(() => {
    const numbers = new Map(invoices?.map((i) => [i.invoiceId, nameOf(i)]));
    const legal = new Map(suppliers?.map((s) => [s.supplierId, s.legalName]));
    return { invoice: (id) => (id ? numbers.get(id) ?? null : null), supplier: (id) => (id ? legal.get(id) ?? null : null) };
  }, [invoices, suppliers]);
  const entries = useMemo(() => (data?.entries ?? [])
    .filter((e) => (!action || actionGroup(e.action) === action) && (!invoiceId || invoiceIdOf(e) === invoiceId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [data, action, invoiceId]);

  const filtered = Boolean(action || invoiceId);
  // The design's pill is 170px; widen only for the labels that would be cut off.
  const longInvoice = options.some((o) => o.id === invoiceId && o.label.includes('·'));
  const setFilter = (nextAction: string, nextInvoice: string) => {
    const q = new URLSearchParams();
    if (nextAction) q.set('action', nextAction);
    if (nextInvoice) q.set('invoiceId', nextInvoice);
    router.replace(q.size ? `/audit?${q}` : '/audit', { scroll: false });
  };

  return (
    <>
      <PageHeader title="Audit trail" sub="Every action taken, with its on-chain transaction where one exists" cta={<>
        <select aria-label="Action" value={action} onChange={(e) => setFilter(e.target.value, invoiceId)} style={{ ...PILL_SELECT, width: action === 'changes' ? 200 : PILL_SELECT.width }}>
          <option value="">All actions</option>
          {GROUPS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <select aria-label="Invoice" value={invoiceId} onChange={(e) => setFilter(action, e.target.value)} style={{ ...PILL_SELECT, width: longInvoice ? 'auto' : PILL_SELECT.width, maxWidth: '100%' }}>
          <option value="">All invoices</option>
          {invoiceId && !options.some((o) => o.id === invoiceId) && <option value={invoiceId}>Selected invoice</option>}
          {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
        <Button kind="white" icon="down" title={`Download ${plural(entries.length, 'entry', 'entries')} as shown`}
          disabledReason={entries.length ? null : 'There is nothing to export.'} onClick={() => saveJson(entries, 'audit-trail.json')}>Export JSON</Button>
      </>} />
      {!data && error ? <ErrorState error={error} onRetry={() => void refetch()} />
        : !data ? (
          <section aria-label="Loading audit trail" className="rise" style={AUDIT_PANEL}>
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} style={{ display: 'flex', gap: 24, padding: '20px 0 20px 32px', borderBottom: i < 5 ? `1px solid ${T.line}` : undefined }}>
                <Skeleton width={60} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}><Skeleton width={180} /><Skeleton width="45%" /><Skeleton width="65%" /></div>
              </div>
            ))}
          </section>
        ) : entries.length ? <AuditList key={`${action}|${invoiceId}`} entries={entries} names={names} />
        : (
          <section className="rise" style={AUDIT_PANEL}>
            {filtered ? (
              <EmptyState icon="scroll" title="Nothing matches these filters" body="No recorded action fits both the action type and the invoice.">
                <Button onClick={() => setFilter('', '')}>Clear filters</Button>
              </EmptyState>
            ) : (
              <EmptyState icon="scroll" title="No activity yet" body="Uploads, screenings, approvals and payments are recorded here as they happen.">
                <Button href="/invoices">Upload an invoice</Button>
              </EmptyState>
            )}
          </section>
        )}
    </>
  );
}
