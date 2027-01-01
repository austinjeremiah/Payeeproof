'use client';
import { useEffect, useMemo, useRef } from 'react';
import { Icon, Mono, TxLink } from '@/components/ui';
import { useLive } from '@/lib/query-context';
import { useEventStream, type LiveEvent } from '@/hooks/stream';
import { narrate, secondsBetween, type Beat, type Tone } from '@/lib/narrate';
import { T } from '@/lib/theme';

/**
 * What the agent is doing, as it does it.
 *
 * Six real things happen to an invoice — it is read, checked against the
 * chain, reviewed, decided, paid, and the surplus put to work — and until now
 * a person saw a status badge change colour. Every one of those steps already
 * published an event that nothing listened to.
 *
 * The narration comes from the events' own payloads, so this shows what
 * happened rather than what usually happens: when the registry check names
 * two addresses, those are the two addresses that were compared.
 */

const TONE: Record<Tone, { fg: string; bg: string }> = {
  working: { fg: T.mute, bg: T.raise },
  good: { fg: T.greenText, bg: T.greenBg },
  bad: { fg: T.redText, bg: T.redBg },
  wait: { fg: T.amberText, bg: T.amberBg },
};

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function Row({ beat, at, gap, last }: { beat: Beat; at: string; gap: number | null; last: boolean }) {
  const tone = TONE[beat.tone];
  return (
    <li className="pop" style={{ display: 'flex', gap: 14, listStyle: 'none', position: 'relative' }}>
      {/* The spine: a line from this marker to the next, so the beats read as one sequence. */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
        <span
          className={beat.tone === 'working' ? 'spin' : undefined}
          style={{
            width: 34, height: 34, borderRadius: '50%', background: tone.bg, color: tone.fg,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <Icon name={beat.icon} size={16} />
        </span>
        {!last && <span className="gy" style={{ flex: 1, width: 2, background: T.line, minHeight: 14, transformOrigin: 'top' }} />}
      </div>

      <div style={{ flex: 1, minWidth: 0, paddingBottom: last ? 0 : 18 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 8 }}>
          <p style={{ margin: 0, fontSize: 14.5, fontWeight: 600, color: T.ink }}>{beat.title}</p>
          <span style={{ fontSize: 12, color: T.faint, fontVariantNumeric: 'tabular-nums' }}>
            {time(at)}
            {gap !== null && gap >= 0.1 ? ` · +${gap.toFixed(1)}s` : ''}
          </span>
        </div>

        {beat.detail && (
          <p style={{ margin: '3px 0 0', fontSize: 13.5, color: T.soft, lineHeight: 1.55 }}>{beat.detail}</p>
        )}

        {beat.fields && beat.fields.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 20px', marginTop: 8 }}>
            {beat.fields.map((f) => (
              <span key={f.label} style={{ display: 'flex', alignItems: 'baseline', gap: 7, fontSize: 13 }}>
                <span style={{ color: T.mute }}>{f.label}</span>
                <Mono size={12.5} color={f.tone ? TONE[f.tone].fg : T.ink}>{f.value}</Mono>
              </span>
            ))}
          </div>
        )}

        {beat.txHash && (
          <div style={{ marginTop: 8 }}><TxLink hash={beat.txHash} /></div>
        )}
      </div>
    </li>
  );
}

export function AgentStory({ invoiceId, max = 40 }: { invoiceId?: string; max?: number }) {
  const { events, connected } = useEventStream();
  const live = useLive();
  const endRef = useRef<HTMLDivElement>(null);

  const beats = useMemo(() => {
    const out: Array<{ beat: Beat; at: string; key: number }> = [];
    for (const e of events as LiveEvent[]) {
      const beat = narrate(e);
      if (!beat) continue;
      // On an invoice page, show that invoice's story plus anything without an
      // invoice of its own — the treasury sweep that a payment triggered
      // belongs to it even though the event does not say so.
      if (invoiceId && beat.invoiceId && beat.invoiceId !== invoiceId) continue;
      out.push({ beat, at: e.at, key: e.seq });
    }
    return out.slice(-max);
  }, [events, invoiceId, max]);

  // Follow new steps as they arrive. Not when there are none yet, and never in
  // the home page preview, where this would scroll the whole page down to it.
  useEffect(() => {
    if (live && beats.length > 0) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [live, beats.length]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      {beats.length === 0 ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0 2px' }}>
          <span className={connected ? undefined : 'spin'} style={{ color: T.mute, display: 'flex' }}>
            <Icon name={connected ? 'bot' : 'refresh'} size={17} />
          </span>
          <p style={{ margin: 0, fontSize: 13.5, color: T.mute }}>
            {connected
              ? 'Nothing is happening yet. Email an invoice in, or upload one, and it appears here.'
              : 'Connecting to the pipeline…'}
          </p>
        </div>
      ) : (
        <ul style={{ margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
          {beats.map((b, i) => (
            <Row
              key={b.key}
              beat={b.beat}
              at={b.at}
              gap={i === 0 ? null : secondsBetween(beats[i - 1]!.at, b.at)}
              last={i === beats.length - 1}
            />
          ))}
        </ul>
      )}
      <div ref={endRef} />
    </div>
  );
}
