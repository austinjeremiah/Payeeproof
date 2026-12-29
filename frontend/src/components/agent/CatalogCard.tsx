'use client';
import { Button, Card, copyText, DefList, EmptyState, ErrorState, Mono, Skeleton } from '@/components/ui';
import { useAgentCatalog } from '@/hooks/queries';
import { T } from '@/lib/theme';
import type { AgentService } from '@/types/api';

const Service = ({ service: s }: { service: AgentService }) => (
  <>
    <h3 style={{ margin: '0 0 6px', fontFamily: T.mono, fontSize: 16, fontWeight: 500, overflowWrap: 'anywhere' }}>{s.id}</h3>
    <p style={{ margin: '0 0 14px', color: T.soft, textWrap: 'pretty' }}>{s.description}</p>
    <DefList rows={[
      ['Price', <span key="p"><strong>{s.price.amount}</strong> {s.price.currency} per request</span>],
      ['Protocols', <Mono key="r">{s.protocols.join(', ')}</Mono>],
      ['Endpoint', <Mono key="e" color={T.ink} size={12.5} style={{ overflowWrap: 'anywhere' }}>{s.endpoint}</Mono>],
    ]} />
  </>
);

export function CatalogCard() {
  const { data, error, refetch } = useAgentCatalog();
  const services = data?.services ?? [];
  return (
    <Card title="Service catalog" order={1} style={{ flex: '1 1 360px' }} foot={<>
      <Button kind="ghost" icon="copy" disabledReason={data ? null : 'The catalog is not loaded.'}
        onClick={() => void copyText(JSON.stringify(data, null, 2), 'Manifest copied')}>Copy manifest</Button>
      <span />
    </>}>
      {data ? (
        services.length ? services.map((s, i) => <div key={s.id} style={{ marginTop: i ? 24 : 0 }}><Service service={s} /></div>)
          : <EmptyState icon="bot" title="No services" body="The catalog does not offer any paid service yet." />
      ) : error ? <ErrorState error={error} onRetry={() => void refetch()} /> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {[190, 320, 260, 240, 300].map((w) => <Skeleton key={w} width={w} />)}
        </div>
      )}
    </Card>
  );
}
