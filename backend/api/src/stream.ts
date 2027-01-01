import { redis } from './queue.js';

export const EVENT_CHANNEL = 'payeeproof:events';

/** Event names mirror 00-CONTRACT §11. */
export type StreamEvent =
  | 'mail.received'
  | 'invoice.uploaded'
  | 'invoice.extracting'
  | 'invoice.extracted'
  | 'invoice.extraction_failed'
  | 'invoice.screened'
  | 'invoice.blocked'
  | 'invoice.approved'
  | 'invoice.settled'
  | 'supplier.change_requested'
  | 'supplier.change_approved'
  | 'proof.started'
  | 'invoice.risk_assessed'
  | 'autopilot.evaluating'
  | 'autopilot.decided'
  | 'autopilot.funding'
  | 'autopilot.bridging'
  | 'autopilot.paid'
  | 'autopilot.held'
  | 'treasury.converted'
  | 'treasury.swept'
  | 'treasury.recalled'
  | 'crosschain.burned'
  | 'crosschain.attested'
  | 'crosschain.minted'
  | 'proof.ready';

export interface StreamMessage {
  event: StreamEvent;
  data: Record<string, unknown>;
  at: string;
}

/**
 * Publish through Redis rather than an in-process emitter: the extraction and
 * screening workers run in a separate process (backend/worker), so an
 * EventEmitter in the API would never see their progress events.
 */
export async function publish(event: StreamEvent, data: Record<string, unknown>) {
  const message: StreamMessage = { event, data, at: new Date().toISOString() };
  try {
    await redis.publish(EVENT_CHANNEL, JSON.stringify(message));
  } catch {
    // A dead Redis must not fail the request that triggered the event; the UI
    // falls back to polling (00-CONTRACT §11).
  }
}

/**
 * Subscribe to the event channel. ioredis connections in subscriber mode
 * cannot issue ordinary commands, so this duplicates the connection and the
 * caller disposes of it.
 */
export function subscribe(onMessage: (m: StreamMessage) => void): () => void {
  const sub = redis.duplicate();
  sub.on('error', () => {});
  void sub.subscribe(EVENT_CHANNEL).catch(() => {});
  sub.on('message', (_channel, payload) => {
    try {
      onMessage(JSON.parse(payload) as StreamMessage);
    } catch {
      /* ignore malformed payloads */
    }
  });
  return () => {
    void sub.quit().catch(() => sub.disconnect());
  };
}
