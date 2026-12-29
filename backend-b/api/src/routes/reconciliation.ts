import type { FastifyInstance } from 'fastify';
import { env } from '../env.js';
import { RECON_ROWS, VALUE_PROTECTED_MINOR } from '../fixtures/index.js';
import { notImplemented, ok } from '../reply.js';

export async function reconRoutes(app: FastifyInstance) {
  app.get('/api/v1/reconciliation', async (_req, reply) => {
    if (env.USE_FIXTURES) {
      const rows = RECON_ROWS;
      return ok(reply, {
        rows,
        summary: {
          total: rows.length,
          settled: rows.filter((r) => r.ledgerDid.settled).length,
          blocked: rows.filter((r) => r.status === 'BLOCKED').length,
          // The dashboard hero number and the pitch line:
          // "$5,000 of fraudulent payment prevented."
          valueProtectedMinor: VALUE_PROTECTED_MINOR,
        },
      });
    }
    return notImplemented(reply, 'B13', 'Reconciliation');
  });
}
