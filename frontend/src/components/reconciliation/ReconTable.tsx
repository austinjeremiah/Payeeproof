'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { CSSProperties, ReactNode } from 'react';
import { Amount, Icon, Mono, Table, TxLink, type Column, type IconName } from '@/components/ui';
import { shortAddr } from '@/lib/format';
import { T } from '@/lib/theme';
import type { ReconRow, SupplierStatus } from '@/types/api';
import { MATCH_LABEL, matchOf, paysElsewhere, type Match } from './data';

const head = (group: string, label: string): ReactNode => (
  <>
    <span style={{ display: 'block', color: T.ink, fontWeight: 600, fontSize: 13.5, minHeight: 22 }}>{group || ' '}</span>{label}
  </>
);
const GLYPH: Record<Match, { icon: IconName; color: string; size: number }> = {
  match: { icon: 'check', color: T.greenText, size: 24 }, blocked: { icon: 'ban', color: T.redText, size: 24 },
  failed: { icon: 'x', color: T.redText, size: 22 }, mismatch: { icon: 'warn', color: T.redText, size: 22 },
  inflight: { icon: 'refresh', color: T.amberText, size: 22 },
};
const STATUS: Record<SupplierStatus, string> = { ACTIVE: 'Active', PENDING: 'Pending', SUSPENDED: 'Suspended' };
const DIVIDE: CSSProperties = { borderLeft: `1px solid ${T.line}` };

const columns: Column<ReconRow>[] = [
  { key: 'invoice', head: head('', 'Invoice'), width: 14, cell: (r) => (
    <Link href={`/invoices/${r.invoiceId}`} title={r.supplier} style={{ color: T.ink, fontWeight: 600 }}>{r.invoiceNumber ?? 'No number'}</Link>) },
  { key: 'docAmount', head: head('Document said', 'Amount'), width: 13, align: 'right', cellStyle: () => DIVIDE,
    cell: (r) => <Amount minor={r.documentSays.amountMinor} currency={r.documentSays.currency} /> },
  { key: 'paysTo', head: head('', 'Pays to'), width: 17,
    cellStyle: (r) => (paysElsewhere(r) ? { boxShadow: `inset 3px 0 0 ${T.red}`, background: '#FCECEF' } : undefined),
    cell: (r) => {
      const bad = paysElsewhere(r);
      return (
        <span title={bad ? 'Differs from the registered destination' : undefined}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: bad ? T.redText : T.ink, whiteSpace: 'nowrap' }}>
          <Mono>{shortAddr(r.documentSays.beneficiary)}</Mono>
          {bad && <span role="img" aria-label="Mismatch" style={{ display: 'flex' }}><Icon name="warn" size={15} /></span>}
        </span>
      );
    } },
  { key: 'destination', head: head('Registry said', 'Destination'), width: 16, cellStyle: () => DIVIDE, cell: (r) => <Mono>{shortAddr(r.registrySays.destination)}</Mono> },
  { key: 'status', head: head('', 'Status'), width: 9, cell: (r) => (r.registrySays.status ? STATUS[r.registrySays.status] : '—') },
  { key: 'ledgerAmount', head: head('Ledger did', 'Amount'), width: 12, align: 'right', cellStyle: () => DIVIDE,
    cell: (r) => <Amount minor={r.ledgerDid.amountMinor} currency={r.documentSays.currency} /> },
  { key: 'tx', head: head('', 'Transaction'), width: 13, cell: (r) => <TxLink hash={r.ledgerDid.txHash} /> },
  { key: 'match', head: head('', 'Match'), width: 6, align: 'center', cell: (r) => {
    const m = matchOf(r), g = GLYPH[m];
    return <span role="img" aria-label={MATCH_LABEL[m]} title={MATCH_LABEL[m]} style={{ display: 'inline-flex', color: g.color }}><Icon name={g.icon} size={g.size} /></span>;
  } },
];

export function ReconTable({ rows, loading }: { rows: ReconRow[]; loading: boolean }) {
  const router = useRouter();
  return <Table columns={columns} rows={rows} rowKey={(r) => r.invoiceId} minWidth={1080} loading={loading} skeletonRows={7}
    onRowClick={(r) => router.push(`/invoices/${r.invoiceId}`)} />;
}
