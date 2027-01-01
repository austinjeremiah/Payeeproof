'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { invoiceHref, newestFirst } from '@/components/invoices/parts';
import { LiveAgentCard } from '@/components/agent/LiveCard';
import { EmptyOverview } from '@/components/overview/EmptyOverview';
import { FanCards } from '@/components/overview/FanCards';
import { useGreeting } from '@/components/overview/hooks';
import { ProtectionCard } from '@/components/overview/ProtectionCard';
import { RecentInvoices } from '@/components/overview/RecentInvoices';
import { SayCard } from '@/components/overview/SayCard';
import { SummaryStats } from '@/components/overview/SummaryStats';
import { WeeklyChart } from '@/components/overview/WeeklyChart';
import { useConfig, useInvoices, useReconciliation, useSuppliers } from '@/hooks/queries';
import { useLive } from '@/lib/query-context';
import { T } from '@/lib/theme';
import { useUi } from '@/lib/ui-store';

/** `?demo=1` opens the guided demo once. Read from the address bar so this screen needs no Suspense boundary. */
function useDemoParam() {
  const live = useLive();
  const router = useRouter();
  const setDemoOpen = useUi((s) => s.setDemoOpen);
  useEffect(() => {
    if (!live) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('demo') !== '1') return;
    setDemoOpen(true);
    url.searchParams.delete('demo');
    router.replace(url.pathname + url.search, { scroll: false });
  }, [live, router, setDemoOpen]);
}

function headline(total: number, blocked: number) {
  if (total === 0) return 'let’s get set up';
  if (blocked === 0) return 'every payment checks out';
  return blocked === 1 ? 'one payment was stopped' : `${blocked} payments were stopped`;
}

export function Overview() {
  useDemoParam();
  const invoicesQ = useInvoices(), suppliersQ = useSuppliers(), reconQ = useReconciliation(), configQ = useConfig();
  const greeting = useGreeting();
  const invoices = invoicesQ.data?.items, suppliers = suppliersQ.data?.items, recon = reconQ.data;
  const blocked = newestFirst(invoices?.filter((i) => i.status === 'BLOCKED') ?? []);
  const blockedHref = blocked[0] ? invoiceHref(blocked[0]) : '/invoices';
  const invoicesError = invoicesQ.error, suppliersError = suppliersQ.error, reconError = reconQ.error;
  const down = invoicesError !== null;
  const failed = invoicesError ?? suppliersError ?? reconError;
  const retry = () => [invoicesQ, suppliersQ, reconQ, configQ].forEach((q) => void q.refetch());

  return (
    <>
      <PageHeader
        title={<><span style={{ color: T.mute }}>{greeting}</span>{' '}{invoices ? headline(invoices.length, blocked.length) : down ? 'we can’t load your payments' : <Skeleton width={280} height={28} />}</>}
        sub="Supplier payment security on Stellar"
        cta={<Button icon="up" href="/invoices?upload=1">Upload invoice</Button>}
      />
      {failed && <ErrorState error={failed} onRetry={retry} />}
      {down ? null : invoices?.length === 0 ? <EmptyOverview /> : (
        <>
          <FanCards invoices={invoices} blockedHref={blockedHref} />
          <LiveAgentCard order={2} height={360} />
          <SummaryStats invoices={invoices} suppliers={suppliers} summary={recon?.summary} />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'stretch' }}>
            <WeeklyChart invoices={invoices} />
            <div style={{ flex: '1.7 1 520px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
                <ProtectionCard features={configQ.data?.features} error={configQ.error} onRetry={() => void configQ.refetch()} blockedHref={blockedHref} />
                <SayCard invoices={invoices} suppliers={suppliers} />
              </div>
              <RecentInvoices invoices={invoices} suppliers={suppliers} />
            </div>
          </div>
        </>
      )}
    </>
  );
}
