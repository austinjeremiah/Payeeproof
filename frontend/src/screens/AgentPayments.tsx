'use client';
import { AgentStory } from '@/components/agent/AgentStory';
import { CatalogCard } from '@/components/agent/CatalogCard';
import { PaymentsCard } from '@/components/agent/PaymentsCard';
import { TryItCard } from '@/components/agent/TryItCard';
import { Card, PageHeader } from '@/components/ui';

/**
 * The agent, in one place.
 *
 * This page used to be the x402 service catalogue alone, which read as a
 * protocol demonstration sitting beside the product rather than part of it.
 * What the agent actually does all day — read an invoice, check it against
 * the chain, decide, pay, put the surplus to work — now leads, and paying
 * for data is one more thing it does rather than the whole page.
 */
export function AgentPayments() {
  return (
    <>
      <PageHeader title="Agent" sub="What it is doing, as it does it" />
      <Card title="Live" order={1} pad="8px 22px 20px">
        <AgentStory />
      </Card>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'stretch' }}>
        <CatalogCard />
        <TryItCard />
      </div>
      <PaymentsCard />
    </>
  );
}
