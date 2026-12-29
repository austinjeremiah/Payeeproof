'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ApproveDialog } from '@/components/signing/ApproveDialog';
import { Amount, Button, EmptyState, ErrorState, Icon, Mono, Note, PageHeader, Panel, SMALL, Skeleton, StatusBadge, Table, type Column } from '@/components/ui';
import { useCooldownSecs, useInvoices, useSuppliers, withinCooldown } from '@/hooks/queries';
import { useSigner } from '@/hooks/signer';
import { useWallet } from '@/hooks/wallet';
import { formatDuration, shortAddr, timeAgoLong } from '@/lib/format';
import { T } from '@/lib/theme';
import type { Invoice, Supplier } from '@/types/api';

const NUMBER = { color: T.ink, fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } as const;
const CHECK = { width: 20, height: 20, accentColor: T.ink, margin: 0, display: 'block' } as const;

const label = (i: Invoice) => i.invoiceNumber ?? i.fileName;
const list = (xs: string[]) => new Intl.ListFormat('en-GB').format(xs);

export function Approvals() {
  const invoices = useInvoices();
  const suppliers = useSuppliers();
  const cooldown = useCooldownSecs();
  const wallet = useWallet(), signer = useSigner();
  const [unchecked, setUnchecked] = useState<ReadonlySet<string>>(new Set());
  const [signing, setSigning] = useState<Invoice[] | null>(null);
  const rows = useQueue(invoices.data?.items);
  useTick(15_000); // "n minutes ago" and the cooldown expire without any new data

  const waiting = rows.filter((i) => i.status === 'VERIFIED');
  const selected = waiting.filter((i) => !unchecked.has(i.invoiceId));
  const supplierOf = (i: Invoice) => suppliers.data?.items.find((s) => s.supplierId === i.supplierId);
  const recent = waiting.filter((i) => withinCooldown(supplierOf(i), cooldown));
  const toggle = (id: string) => setUnchecked((s) => {
    const next = new Set(s);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const columns: Column<Invoice>[] = [
    {
      key: 'select', width: 5,
      cell: (i) => <input type="checkbox" aria-label={`Select ${label(i)}`} checked={!unchecked.has(i.invoiceId)} disabled={i.status !== 'VERIFIED'} onChange={() => toggle(i.invoiceId)} style={CHECK} />,
    },
    { key: 'invoice', head: 'Invoice', width: 16, cell: (i) => <Link href={`/invoices/${i.invoiceId}`} style={NUMBER}>{label(i)}</Link> },
    {
      key: 'supplier', head: 'Supplier', width: 29,
      cell: (i) => <SupplierCell supplier={supplierOf(i)} loading={suppliers.isPending} recent={i.status === 'VERIFIED' && recent.includes(i)} />,
    },
    { key: 'amount', head: 'Amount', width: 14, align: 'right', cell: (i) => <Amount minor={i.amountMinor} currency={i.currency} /> },
    { key: 'pays', head: 'Pays to', width: 20, cell: (i) => <PaysTo address={i.beneficiary} supplier={supplierOf(i)} known={Boolean(suppliers.data)} /> },
    {
      key: 'actions', width: 16, align: 'right',
      cell: (i) => i.status !== 'VERIFIED' ? <StatusBadge status={i.status} /> : (
        <span style={{ display: 'inline-flex', gap: 8 }}>
          <Button style={SMALL} disabledReason={wallet.reason} onClick={() => setSigning([i])} aria-label={`Approve ${label(i)}`}>Approve</Button>
          <Button kind="ghost" style={SMALL} href={`/invoices/${i.invoiceId}`}>View</Button>
        </span>
      ),
    },
  ];

  const failed = (!invoices.data && invoices.error) || (!suppliers.data && suppliers.error);
  const retry = () => { void invoices.refetch(); void suppliers.refetch(); };

  return (
    <>
      <PageHeader title="Approvals" sub="Invoices verified against the registry and waiting for your approval"
        cta={selected.length > 0 && (
          <Button icon={signer.icon} disabledReason={wallet.reason} onClick={() => setSigning(selected)}>{`Approve selected (${selected.length})`}</Button>
        )} />
      {failed && <ErrorState error={failed} onRetry={retry} />}
      {(invoices.data || !invoices.error) && (
        <Panel order={1}>
          <Table columns={columns} rows={rows} rowKey={(i) => i.invoiceId} minWidth={820} loading={!invoices.data} skeletonRows={2}
            empty={
              <EmptyState icon="finger" title="Nothing is waiting for approval" body="Invoices appear here once they are verified against the registry.">
                <Button href="/invoices">Go to invoices</Button>
              </EmptyState>
            } />
        </Panel>
      )}
      {recent.length > 0 && <CooldownNote invoices={recent} supplierOf={supplierOf} cooldown={cooldown} />}
      {signing && <ApproveDialog invoices={signing} onClose={() => setSigning(null)} />}
    </>
  );
}

/** Verified invoices, plus any that were verified earlier in this visit and have since been approved, so rows do not vanish. */
function useQueue(items: Invoice[] | undefined) {
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const fresh = items?.filter((i) => i.status === 'VERIFIED' && !seen.has(i.invoiceId)) ?? [];
    if (fresh.length) setSeen(new Set([...seen, ...fresh.map((i) => i.invoiceId)]));
  }, [items, seen]);
  return (items ?? []).filter((i) => i.status === 'VERIFIED' || (seen.has(i.invoiceId) && (i.status === 'APPROVED' || i.status === 'SETTLED')));
}

function useTick(ms: number) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

function SupplierCell({ supplier, loading, recent }: { supplier: Supplier | undefined; loading: boolean; recent: boolean }) {
  if (!supplier) return loading ? <Skeleton width="70%" /> : <>—</>;
  if (!recent) return <>{supplier.legalName}</>;
  return (
    <span>{supplier.legalName}<br />
      <span style={{ fontSize: 13, fontWeight: 400, color: T.amberText }}>Payout address changed {timeAgoLong(supplier.lastChangeAt)}</span>
    </span>
  );
}

function PaysTo({ address, supplier, known }: { address: string | null; supplier: Supplier | undefined; known: boolean }) {
  const ok = Boolean(address) && address === supplier?.payoutDestination;
  const color = !known ? T.ink : ok ? T.greenText : T.redText;
  const meaning = ok ? 'Matches the registry' : 'Does not match the registry';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color, whiteSpace: 'nowrap' }}>
      <Mono>{shortAddr(address)}</Mono>
      {known && <span role="img" aria-label={meaning} title={meaning} style={{ display: 'flex' }}><Icon name={ok ? 'check' : 'warn'} size={15} /></span>}
    </span>
  );
}

function CooldownNote({ invoices, supplierOf, cooldown }: { invoices: Invoice[]; supplierOf: (i: Invoice) => Supplier | undefined; cooldown: number }) {
  const names = [...new Set(invoices.map((i) => supplierOf(i)?.legalName ?? ''))];
  const one = names.length === 1;
  return (
    <Note>
      <strong style={{ fontWeight: 600 }}>{list(invoices.map(label))} {invoices.length === 1 ? 'needs' : 'need'} a typed confirmation.</strong>{' '}
      <span style={{ color: T.soft }}>
        {list(names)} changed {one ? 'its payout address' : 'their payout addresses'} within the {formatDuration(cooldown)} cooldown. Confirm it with them out of band first.
      </span>
    </Note>
  );
}
