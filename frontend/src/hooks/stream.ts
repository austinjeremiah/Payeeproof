'use client';
import { useEffect, useRef, useState } from 'react';
import { apiUrl } from '@/lib/api';

/**
 * The pipeline's live events.
 *
 * Every step of screening, the risk review, autopilot and the treasury agent
 * already publishes one of these; until now nothing in the browser listened,
 * which is why six real things could happen to an invoice and the page showed
 * a status badge changing colour.
 *
 * Nothing in the pipeline depends on a client being connected — the backend
 * publishes whether or not anyone is watching, and every screen still polls.
 * This only decides what a person gets to see.
 */

export interface LiveEvent {
  /** 'invoice.screened', 'autopilot.decided', … */
  event: string;
  at: string;
  /** Monotonic, so React keys survive two events in the same millisecond. */
  seq: number;
  data: Record<string, unknown>;
}

const MAX_KEPT = 400;

export function useEventStream(enabled = true) {
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const source = new EventSource(apiUrl('/stream'));

    // EventSource dispatches by event name, and the server names every frame,
    // so there is no 'message' handler to attach: each name is subscribed to
    // explicitly. A name the server adds later needs adding here too, which is
    // the cost of not silently dropping it.
    const NAMES = [
      'stream.open',
      'mail.received',
      'invoice.uploaded', 'invoice.extracting', 'invoice.extracted', 'invoice.extraction_failed',
      'invoice.screened', 'invoice.blocked', 'invoice.approved', 'invoice.settled',
      'invoice.risk_assessed',
      'autopilot.evaluating', 'autopilot.decided', 'autopilot.funding', 'autopilot.bridging', 'autopilot.paid', 'autopilot.held',
      'treasury.swept', 'treasury.recalled', 'treasury.converted',
      'crosschain.burned', 'crosschain.attested', 'crosschain.minted',
      'supplier.change_requested', 'supplier.change_approved',
      'proof.started', 'proof.ready',
    ];

    const onEvent = (name: string) => (e: MessageEvent<string>) => {
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(e.data) as Record<string, unknown>;
      } catch {
        return; // a frame we cannot read is not worth showing
      }
      setEvents((prev) => {
        const next = [
          ...prev,
          { event: name, at: String(data.at ?? new Date().toISOString()), seq: seq.current++, data },
        ];
        // A demo left open for an hour should not grow without bound.
        return next.length > MAX_KEPT ? next.slice(-MAX_KEPT) : next;
      });
      if (name === 'stream.open') setConnected(true);
    };

    const handlers = NAMES.map((n) => {
      const h = onEvent(n);
      source.addEventListener(n, h as EventListener);
      return [n, h] as const;
    });

    source.onopen = () => setConnected(true);
    // EventSource reconnects on its own; say so rather than looking broken.
    source.onerror = () => setConnected(false);

    return () => {
      for (const [n, h] of handlers) source.removeEventListener(n, h as EventListener);
      source.close();
    };
  }, [enabled]);

  return { events, connected, clear: () => setEvents([]) };
}
