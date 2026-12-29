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
    reply.raw.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      // Without this, nginx/proxies buffer the stream and the UI looks frozen.
      'x-accel-buffering': 'no',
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
