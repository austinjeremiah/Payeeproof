'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { AddressCard } from '@/components/suppliers/AddressCard';
import { AutopilotCard } from '@/components/suppliers/AutopilotCard';
import { HistoryCard } from '@/components/suppliers/HistoryCard';
import { InvoicesCard } from '@/components/suppliers/InvoicesCard';
import { KeyCard } from '@/components/suppliers/KeyCard';
import { changeBlockedReason, setParams } from '@/components/suppliers/shared';
import { ReactivateDialog, SuspendDialog } from '@/components/suppliers/StatusDialogs';
import { TermsCard } from '@/components/suppliers/TermsCard';
import { DestChangeDialog } from '@/components/signing/DestChangeDialog';
import { Button, Card, ErrorState, PageHeader, PqBadge, Skeleton, StatusBadge, toast } from '@/components/ui';
import { useInvoices, useSupplier } from '@/hooks/queries';
import { formatDate } from '@/lib/format';
import { useLive } from '@/lib/query-context';
import { T } from '@/lib/theme';

const ROW = { display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'stretch' } as const;
type Open = { kind: 'change'; to?: string } | { kind: 'suspend' | 'reactivate' };

const Crumbs = ({ name }: { name: React.ReactNode }) => (
  <><Link href="/suppliers">Suppliers</Link><span aria-hidden="true">/</span><span style={{ color: T.ink, minWidth: 0, overflowWrap: 'anywhere' }}>{name}</span></>
);

const Lines = ({ count }: { count: number }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 26, padding: '6px 0' }}>
    {Array.from({ length: count }, (_, i) => <Skeleton key={i} width={i % 2 ? '45%' : '80%'} />)}
  </div>
);

function Loading() {
  return (
    <>
      <PageHeader title={<Skeleton width={320} height={34} />} sub={<Skeleton width={220} />} crumbs={<Crumbs name={<Skeleton width={160} />} />} />
      <div style={ROW}>
        <Card title="Authorised payout address" order={1} style={{ flex: '2 1 520px' }}><Lines count={6} /></Card>
        <Card title="Post-quantum key" order={2} style={{ flex: '1 1 320px' }}><Lines count={6} /></Card>
      </div>
      <Card title="Autopilot" order={3}><Lines count={3} /></Card>
      <Card title="Destination change history" order={4}><Lines count={1} /></Card>
      <Card title="Invoices" order={5}><Lines count={3} /></Card>
    </>
  );
}

function SupplierView({ supplierId }: { supplierId: string }) {
  const live = useLive();
  const params = useSearchParams();
  const { data: supplier, error, refetch } = useSupplier(supplierId);
  const invoices = useInvoices().data?.items;
  const [open, setOpen] = useState<Open | null>(null);

  const name = supplier?.legalName;
  // The landing preview renders this screen too; it must not rename that page or react to its URL.
  useEffect(() => { if (live && name) document.title = `PAYEEPROOF · ${name}`; }, [live, name]);

  // `?change=1&to=<address>` opens the change dialog, then leaves a clean URL behind.
  const wantsChange = live && params.get('change') === '1';
  const to = params.get('to') ?? undefined;
  useEffect(() => {
    if (!wantsChange || !supplier) return;
    const reason = changeBlockedReason(supplier);
    if (reason) toast('Address cannot be changed', { body: reason });
    else setOpen({ kind: 'change', to });
    setParams({ change: null, to: null });
  }, [wantsChange, to, supplier]);

  if (!supplier) {
    if (!error) return <Loading />;
    return (
      <>
        <PageHeader title="Supplier" sub="This supplier could not be loaded." crumbs={<Crumbs name="Supplier" />}
          cta={<Button kind="white" href="/suppliers">Back to suppliers</Button>} />
        <ErrorState error={error} onRetry={() => void refetch()} />
      </>
    );
  }

  const change = () => setOpen({ kind: 'change' });
  const close = () => setOpen(null);
  const fromInvoice = open?.kind === 'change' && Boolean(open.to)
    && Boolean(invoices?.some((i) => i.supplierId === supplierId && i.status === 'BLOCKED' && i.beneficiary === open.to));

  return (
    <>
      <PageHeader title={<span style={{ overflowWrap: 'anywhere' }}>{supplier.legalName}</span>}
        sub={`${supplier.taxId} · ${supplier.onChain ? 'registered' : 'added'} ${formatDate(supplier.createdAt)}`}
        crumbs={<Crumbs name={supplier.legalName} />}
        badges={<><StatusBadge status={supplier.status} /><PqBadge hasKey={Boolean(supplier.mldsaPublicKey)} /></>}
        cta={<Button onClick={change} disabledReason={changeBlockedReason(supplier)}>Change payout address</Button>} />
      <div style={ROW}>
        <AddressCard supplier={supplier} onChange={change} onSuspend={() => setOpen({ kind: 'suspend' })} onReactivate={() => setOpen({ kind: 'reactivate' })} />
        <KeyCard supplier={supplier} />
      </div>
      <div style={ROW}>
        <TermsCard supplier={supplier} />
      </div>
      <AutopilotCard supplier={supplier} />
      <HistoryCard supplier={supplier} />
      <InvoicesCard supplier={supplier} />
      {open?.kind === 'change' && <DestChangeDialog supplier={supplier} initialDestination={open.to} fromInvoice={fromInvoice} onClose={close} />}
      {open?.kind === 'suspend' && <SuspendDialog supplier={supplier} onClose={close} />}
      {open?.kind === 'reactivate' && <ReactivateDialog supplier={supplier} onClose={close} />}
    </>
  );
}

/** `useSearchParams` needs a Suspense boundary. */
export function SupplierDetail({ supplierId }: { supplierId: string }) {
  return <Suspense><SupplierView key={supplierId} supplierId={supplierId} /></Suspense>;
}
