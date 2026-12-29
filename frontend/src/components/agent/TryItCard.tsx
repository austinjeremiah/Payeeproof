'use client';
import { useState } from 'react';
import { Button, enter, ErrorState, Field, INPUT } from '@/components/ui';
import { useAgentCatalog, useSuppliers } from '@/hooks/queries';
import { T } from '@/lib/theme';
import { protocolOf } from './protocol';
import { useAgentRun } from './useAgentRun';

export function TryItCard() {
  const catalog = useAgentCatalog(), suppliers = useSuppliers();
  const { lines, running, run } = useAgentRun();
  const [supplier, setSupplier] = useState('');

  const service = catalog.data?.services[0];
  const list = suppliers.data?.items ?? [];
  const supplierId = list.some((s) => s.supplierId === supplier) ? supplier : list[0]?.supplierId ?? '';
  const reason = !service ? 'No service in the catalog yet.' : !supplierId ? 'Register a supplier first.' : null;

  return (
    <section className="rise" style={{ ...enter(2), flex: '1.4 1 520px', minWidth: 0, background: T.card, borderRadius: 20, overflow: 'hidden' }}>
      <form style={{ padding: '18px 20px', display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '16px 24px' }}
        onSubmit={(e) => { e.preventDefault(); if (!reason && !running && service) void run({ endpoint: service.endpoint, supplierId }); }}>
        <div style={{ flex: '1 1 170px', minWidth: 0 }}>
          <Field id="agent-supplier" label="Supplier">
            <select id="agent-supplier" value={supplierId} onChange={(e) => setSupplier(e.target.value)} disabled={!list.length} style={INPUT}>
              {!list.length && <option value="">{suppliers.data ? 'No suppliers yet' : suppliers.error ? 'Unavailable' : 'Loading…'}</option>}
              {list.map((s) => <option key={s.supplierId} value={s.supplierId}>{s.legalName}</option>)}
            </select>
          </Field>
        </div>
        <div>
          <div style={{ fontSize: 14, fontWeight: 600 }}>Protocol</div>
          <span style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, color: service ? T.ink : T.mute }}>{service?.protocols.map((p) => protocolOf(p).label).join(', ') || '—'}</span>
        </div>
        <Button type="submit" icon="play" style={{ minHeight: 44 }} busy={running ? 'Running…' : null} disabledReason={reason}>Run agent request</Button>
      </form>
      {!suppliers.data && suppliers.error && (
        <div style={{ margin: '0 14px 14px' }}><ErrorState error={suppliers.error} onRetry={() => void suppliers.refetch()} /></div>
      )}
      <div role="log" aria-label="Agent request" style={{ background: T.paper, margin: '0 14px 14px', borderRadius: 18, padding: '22px 24px', fontFamily: T.mono, fontSize: 14, lineHeight: 1.95, color: T.body, minHeight: 290, boxSizing: 'border-box', overflowWrap: 'anywhere' }}>
        {!lines.length && !running && <div style={{ color: T.mute }}>Run a request to watch the agent hit the paywall, pay and get through. Paying takes up to 30 seconds.</div>}
        {lines.map((line, i) => <div key={i} className="fadein">{line}</div>)}
      </div>
    </section>
  );
}
