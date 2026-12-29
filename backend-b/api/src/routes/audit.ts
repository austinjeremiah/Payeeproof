import type { FastifyInstance } from 'fastify';
import { env } from '../env.js';
import { AUDIT_ENTRIES } from '../fixtures/index.js';
import { notImplemented, ok } from '../reply.js';

export async function auditRoutes(app: FastifyInstance) {
  app.get('/api/v1/audit', async (req, reply) => {
    const { invoiceId } = req.query as { invoiceId?: string };
    if (env.USE_FIXTURES) {
      const entries = invoiceId
        ? AUDIT_ENTRIES.filter((e) => e.invoiceId === invoiceId)
        : AUDIT_ENTRIES;
      return ok(reply, { entries });
    }
    return notImplemented(reply, 'B13', 'Audit trail');
  });
}
