'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { RegisterDialog } from '@/components/suppliers/RegisterDialog';
import { RowMenu } from '@/components/suppliers/RowMenu';
import { setParams } from '@/components/suppliers/shared';
import { ReactivateDialog, SuspendDialog } from '@/components/suppliers/StatusDialogs';
import { DestChangeDialog } from '@/components/signing/DestChangeDialog';
import { Button, CopyField, EmptyState, ErrorState, Icon, IconButton, INPUT, PageHeader, Panel, PqBadge, StatusBadge, Table, type Column } from '@/components/ui';
import { useCooldownSecs, useSuppliers, withinCooldown } from '@/hooks/queries';
import { formatDuration, timeAgo } from '@/lib/format';
import { T } from '@/lib/theme';
import type { Supplier, SupplierStatus } from '@/types/api';

const STATUSES: [SupplierStatus, string][] = [['ACTIVE', 'Active'], ['PENDING', 'Pending'], ['SUSPENDED', 'Suspended']];
const FILTER = { ...INPUT, background: T.card };
const HIDDEN = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' } as const;

type Action = { kind: 'change' | 'suspend' | 'reactivate'; supplierId: string };

function SuppliersView() {
  const params = useSearchParams();
  const { data, error, refetch, isFetching } = useSuppliers();
  const cooldown = useCooldownSecs();

  // The input keeps its own state so the caret does not jump; the URL mirrors it.
  const urlQ = params.get('q') ?? '';
  const [q, setQ] = useState(urlQ);
  useEffect(() => { setQ(new URLSearchParams(window.location.search).get('q') ?? ''); }, [urlQ]);
  const status = STATUSES.find(([s]) => s === params.get('status'))?.[0] ?? '';

  const [registering, setRegistering] = useState(false);
  const closeRegister = () => { setRegistering(false); setParams({ register: null }); };
  const [action, setAction] = useState<Action | null>(null);

  const all = data?.items ?? [];
  const needle = q.trim().toLowerCase();
  const rows = all.filter((s) => (!status || s.status === status) && `${s.legalName} ${s.taxId}`.toLowerCase().includes(needle));
  const target = all.find((s) => s.supplierId === action?.supplierId);
  const register = () => setRegistering(true);

  const columns: Column<Supplier>[] = [
    { key: 'status', head: 'Status', width: 12, cell: (s) => <StatusBadge status={s.status} /> },
    { key: 'name', head: 'Legal name', width: 30, cell: (s) => (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
        <Link href={`/suppliers/${s.supplierId}`} style={{ color: T.ink, fontWeight: 600 }}>{s.legalName}</Link>
        <PqBadge hasKey={Boolean(s.mldsaPublicKey)} />
      </span>
    ) },
    { key: 'tax', head: 'Tax ID', width: 14, cell: (s) => <span style={{ whiteSpace: 'nowrap' }}>{s.taxId}</span> },
    { key: 'dest', head: 'Payout destination', width: 23, cell: (s) => <CopyField value={s.payoutDestination} /> },
    { key: 'changed', head: 'Last changed', width: 14, cell: (s) => (withinCooldown(s, cooldown)
      ? <span style={{ color: T.amberText }} title={`Within the ${formatDuration(cooldown)} cooldown window`}>{timeAgo(s.lastChangeAt)}</span>
      : <span style={{ color: T.mute }}>{timeAgo(s.lastChangeAt)}</span>) },
    { key: 'menu', width: 7, align: 'right', cell: (s) => {
      const open = (kind: Action['kind']) => () => setAction({ kind, supplierId: s.supplierId });
      return <RowMenu supplier={s} onChangeAddress={open('change')} onSuspend={open('suspend')} onReactivate={open('reactivate')} />;
    } },
  ];

  const empty = all.length === 0
    ? (
      <EmptyState icon="bldg" title="No suppliers yet" body="Register the companies you pay. PAYEEPROOF will refuse to pay anyone else.">
        <Button icon="plus" onClick={register}>Register supplier</Button>
      </EmptyState>
    )
    : (
      <EmptyState icon="search" title="No matching suppliers" body="No supplier matches this search and status.">
        <Button kind="ghost" onClick={() => { setQ(''); setParams({ q: null, status: null }); }}>Clear filters</Button>
      </EmptyState>
    );

  return (
    <>
      <PageHeader title="Suppliers" sub="Registered payees and their authorised payout addresses"
        cta={<Button icon="plus" onClick={register}>Register supplier</Button>} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <div style={{ flex: '1 1 260px', position: 'relative' }}>
          <label htmlFor="q" style={HIDDEN}>Search suppliers</label>
          <span style={{ position: 'absolute', left: 12, top: 14, color: T.mute, display: 'flex' }}><Icon name="search" /></span>
          <input id="q" value={q} placeholder="Search by name or tax ID" autoComplete="off" style={{ ...FILTER, paddingLeft: 38 }}
            onChange={(e) => { setQ(e.target.value); setParams({ q: e.target.value }); }} />
        </div>
        <select aria-label="Status" value={status} onChange={(e) => setParams({ status: e.target.value })} style={{ ...FILTER, width: 160 }}>
          <option value="">All statuses</option>
          {STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <IconButton label="Refresh" icon="refresh" size={44} className={isFetching ? 'spin' : undefined} aria-busy={isFetching} onClick={() => void refetch()} />
      </div>
      {error && !data ? <ErrorState error={error} onRetry={() => void refetch()} /> : (
        <Panel order={1}>
          <Table columns={columns} rows={rows} rowKey={(s) => s.supplierId} minWidth={820} loading={!data} empty={empty} />
        </Panel>
      )}
      {(registering || params.get('register') === '1') && <RegisterDialog suppliers={all} onClose={closeRegister} />}
      {target && action?.kind === 'change' && <DestChangeDialog supplier={target} onClose={() => setAction(null)} />}
      {target && action?.kind === 'suspend' && <SuspendDialog supplier={target} onClose={() => setAction(null)} />}
      {target && action?.kind === 'reactivate' && <ReactivateDialog supplier={target} onClose={() => setAction(null)} />}
    </>
  );
}

/** `useSearchParams` needs a Suspense boundary. */
export function Suppliers() { return <Suspense><SuppliersView /></Suspense>; }
