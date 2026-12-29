'use client';
import { CatalogCard } from '@/components/agent/CatalogCard';
import { PaymentsCard } from '@/components/agent/PaymentsCard';
import { TryItCard } from '@/components/agent/TryItCard';
import { PageHeader } from '@/components/ui';

export function AgentPayments() {
  return (
    <>
      <PageHeader title="Agent payments" sub="Autonomous agents pay per request for verified supplier data" />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'stretch' }}>
        <CatalogCard />
        <TryItCard />
      </div>
      <PaymentsCard />
    </>
  );
}
