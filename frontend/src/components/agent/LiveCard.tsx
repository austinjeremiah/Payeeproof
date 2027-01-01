'use client';
import { Card, Icon } from '@/components/ui';
import { AgentStory } from '@/components/agent/AgentStory';
import { useEventStream } from '@/hooks/stream';
import { T } from '@/lib/theme';

/**
 * The agent's work, on the page, while it happens.
 *
 * Everything this product does of interest happens in the seconds after an
 * invoice arrives, and all of it used to be invisible: a badge went from
 * grey to green and the reading, the registry check, the risk review, the
 * currency it had to go and buy and the payment itself were a gap in between.
 *
 * Each of those steps already published an event. This listens.
 */

function Live({ connected }: { connected: boolean }) {
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: T.mute }}>
      <span
        className={connected ? 'pulse' : undefined}
        style={{
          width: 8, height: 8, borderRadius: '50%',
          background: connected ? T.greenText : T.faint,
        }}
      />
      {connected ? 'live' : 'reconnecting'}
    </span>
  );
}

export function LiveAgentCard({
  invoiceId,
  title = 'What the agent is doing',
  height = 420,
  order,
}: { invoiceId?: string; title?: string; height?: number; order?: number }) {
  const { connected } = useEventStream();
  return (
    <Card title={title} right={<Live connected={connected} />} order={order} pad="8px 22px 18px">
      <div style={{ maxHeight: height, overflowY: 'auto', paddingRight: 4 }}>
        <AgentStory invoiceId={invoiceId} />
      </div>
    </Card>
  );
}

/** The same thing, for a page that already has its own heading. */
export function LiveAgentStrip({ invoiceId }: { invoiceId?: string }) {
  const { connected } = useEventStream();
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 500, color: T.ink }}>
          <Icon name="bot" size={16} /> What the agent is doing
        </span>
        <Live connected={connected} />
      </div>
      <AgentStory invoiceId={invoiceId} />
    </div>
  );
}
