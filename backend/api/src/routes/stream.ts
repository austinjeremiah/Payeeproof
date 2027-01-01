import type { FastifyInstance } from 'fastify';
import { subscribe } from '../stream.js';

const HEARTBEAT_MS = 15_000;

export async function streamRoutes(app: FastifyInstance) {
  /**
   * Server-sent events, per 00-CONTRACT §11. Frontend subscribes with
   * EventSource; if this ever becomes a time sink the documented fallback is
   * 2-second polling of GET /invoices/:id, which is why nothing in the
   * pipeline depends on a client being connected.
   */
  app.get('/api/v1/stream', (req, reply) => {
    // Writing to reply.raw goes out underneath Fastify, so the CORS plugin's
    // hook never runs and its headers never reach the wire. Every other route
    // gets them; this one has to say the same thing for itself.
    //
    // It matters more here than anywhere else. A missing header on a fetch is
    // a visible console error, but EventSource answers a cross-origin refusal
    // by retrying in silence, so the page sits on "connecting" and looks like
    // a backend that is down rather than a header that is absent.
    //
    // Mirrors `cors({ origin: true, credentials: true })` in server.ts: echo
    // whatever origin asked, which is what that setting does.
    const origin = req.headers.origin;
    reply.raw.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      // Without this, nginx/proxies buffer the stream and the UI looks frozen.
      'x-accel-buffering': 'no',
      ...(origin
        ? {
            'access-control-allow-origin': origin,
            'access-control-allow-credentials': 'true',
            vary: 'Origin',
          }
        : {}),
    });

    const send = (event: string, data: unknown) => {
      reply.raw.write(`event: ${event}\n`);
      reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    send('stream.open', { at: new Date().toISOString() });

    const unsubscribe = subscribe((m) => send(m.event, { ...m.data, at: m.at }));

    // Comment frames keep intermediaries from closing an idle connection.
    const heartbeat = setInterval(() => {
      reply.raw.write(`: ping ${Date.now()}\n\n`);
    }, HEARTBEAT_MS);
    heartbeat.unref();

    const cleanup = () => {
      clearInterval(heartbeat);
      unsubscribe();
    };
    req.raw.on('close', cleanup);
    req.raw.on('error', cleanup);
  });
}
