import type { FastifyInstance } from 'fastify';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { AUDIT_ENTRIES } from '../fixtures/index.js';
import { ok } from '../reply.js';

export async function auditRoutes(app: FastifyInstance) {
  app.get('/api/v1/audit', async (req, reply) => {
    const { invoiceId } = req.query as { invoiceId?: string };
    if (env.USE_FIXTURES) {
      const entries = invoiceId
        ? AUDIT_ENTRIES.filter((e) => e.invoiceId === invoiceId)
        : AUDIT_ENTRIES;
      return ok(reply, { entries });
    }

    const rows = await prisma.auditEntry.findMany({
      where: invoiceId ? { invoiceDbId: invoiceId } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return ok(reply, {
      entries: rows.map((e) => ({
        id: e.id,
        invoiceId: e.invoiceDbId,
        actor: e.actor,
        action: e.action,
        detail: e.detail,
        txHash: e.txHash,
        ledger: e.ledger,
        createdAt: e.createdAt.toISOString(),
      })),
    });
  });
}
