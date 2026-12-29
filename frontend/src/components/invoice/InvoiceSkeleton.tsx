import Link from 'next/link';
import { Card, PageHeader, Skeleton } from '@/components/ui';
import { T } from '@/lib/theme';

export const Crumbs = ({ current }: { current: React.ReactNode }) => (
  <><Link href="/invoices">Invoices</Link><span aria-hidden="true">/</span><span style={{ color: T.ink, minWidth: 0, overflowWrap: 'anywhere' }}>{current}</span></>
);

const Lines = ({ widths }: { widths: string[] }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 28, padding: '12px 0' }}>{widths.map((w, i) => <Skeleton key={i} width={w} />)}</div>
);

export function InvoiceSkeleton() {
  return (
    <>
      <PageHeader crumbs={<Crumbs current={<Skeleton width={110} />} />} title={<Skeleton width={270} height={34} />} sub={<Skeleton width={320} />} />
      <section aria-busy="true" aria-label="Loading invoice" style={{ borderRadius: 26, background: T.card, padding: '22px 26px' }}><Lines widths={['32%', '55%']} /></section>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
        <div style={{ flex: '2 1 520px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 20 }}>
          <Card order={2} title="Extracted fields"><Lines widths={['45%', '60%', '40%', '35%', '55%']} /></Card>
          <Card order={3} title="Timeline"><Lines widths={['70%', '60%', '80%']} /></Card>
        </div>
        <Card order={1} title="Document" style={{ flex: '1 1 320px' }}>
          <div className="skel" style={{ aspectRatio: '3/3.5', background: T.raise, borderRadius: 18 }} />
        </Card>
      </div>
    </>
  );
}
