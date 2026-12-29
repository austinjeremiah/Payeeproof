'use client';
import { useState } from 'react';
import { Button, enter, Mono, TxLink } from '@/components/ui';
import { useSigner, type Signer } from '@/hooks/signer';
import { actionLabel, actionTone, invoiceIdOf } from '@/lib/audit';
import { formatLongDate, formatTime } from '@/lib/format';
import { T } from '@/lib/theme';
import type { AuditEntry } from '@/types/api';
import { actorLine, sentence } from './EntryDetail';

const PAGE = 50;
export const AUDIT_PANEL = { ...enter(1), background: T.card, borderRadius: 24, padding: '0 26px' } as const;

export interface Names { invoice: (id: string | null) => string | null; supplier: (id: string | null) => string | null }

function Entry({ e, names, signer, last, divided }: { e: AuditEntry; names: Names; signer: Signer; last: boolean; divided: boolean }) {
  const body = sentence(e, names.supplier);
  const meta = [actorLine(e, signer), names.invoice(invoiceIdOf(e)), e.ledger != null ? `ledger ${e.ledger.toLocaleString('en-GB')}` : null];
  return (
    <li style={{ position: 'relative', padding: '20px 0 20px 32px', borderBottom: divided ? `1px solid ${T.line}` : undefined, display: 'flex', flexWrap: 'wrap', gap: '6px 24px', alignItems: 'flex-start' }}>
      {!last && <span aria-hidden="true" style={{ position: 'absolute', left: 5, top: 34, bottom: -22, width: 1, background: T.line }} />}
      <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 26, width: 11, height: 11, borderRadius: '50%', background: actionTone(e) }} />
      <Mono color={T.mute} style={{ paddingTop: 3 }}><time dateTime={e.createdAt}>{formatTime(e.createdAt)}</time></Mono>
      <div style={{ flex: '1 1 420px', minWidth: 0 }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{actionLabel(e.action)}</h3>
        <p style={{ margin: '3px 0 0', color: T.mute, fontSize: 14, overflowWrap: 'anywhere' }}>{meta.filter(Boolean).join(' · ')}</p>
        {body && <p style={{ margin: '6px 0 0', color: T.body, overflowWrap: 'anywhere' }}>{body}</p>}
      </div>
      {e.txHash && <TxLink hash={e.txHash} />}
    </li>
  );
}

/** `entries` are newest first. Give it a `key` per filter so paging starts over. */
export function AuditList({ entries, names }: { entries: AuditEntry[]; names: Names }) {
  const [count, setCount] = useState(PAGE);
  const signer = useSigner();
  const days: { day: string; items: AuditEntry[] }[] = [];
  for (const e of entries.slice(0, count)) {
    const day = formatLongDate(e.createdAt), group = days[days.length - 1];
    if (group?.day === day) group.items.push(e); else days.push({ day, items: [e] });
  }
  return (
    <>
      <section className="rise" style={AUDIT_PANEL}>
        {days.map(({ day, items }, d) => (
          <div key={day}>
            <h2 style={{ position: 'sticky', top: 0, zIndex: 2, background: T.card, margin: 0, padding: '16px 0', fontSize: 15, fontWeight: 600, borderBottom: `1px solid ${T.line}` }}>{day}</h2>
            <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {items.map((e, i) => <Entry key={e.id} e={e} names={names} signer={signer} last={i === items.length - 1} divided={i < items.length - 1 || d < days.length - 1} />)}
            </ol>
          </div>
        ))}
      </section>
      {entries.length > count && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, fontSize: 14, color: T.mute }}>
          Showing {count} of {entries.length}
          <Button kind="white" onClick={() => setCount(count + PAGE)}>Show more</Button>
        </div>
      )}
    </>
  );
}
