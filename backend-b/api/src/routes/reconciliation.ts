import type { FastifyInstance } from 'fastify';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { RECON_ROWS, VALUE_PROTECTED_MINOR } from '../fixtures/index.js';
import { ok } from '../reply.js';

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

    const { from, to } = _req.query as { from?: string; to?: string };
    const invoices = await prisma.invoice.findMany({
      where: {
        createdAt: {
          gte: from ? new Date(from) : new Date(Date.now() - 7 * 864e5),
          lte: to ? new Date(to) : new Date(),
        },
      },
      include: { supplier: true, findings: true },
      orderBy: { createdAt: 'desc' },
    });

    // Three columns per invoice: what the DOCUMENT said, what the REGISTRY
    // said, and what the LEDGER actually did.
    const rows = invoices.map((i) => ({
      invoiceId: i.id,
      invoiceNumber: i.invoiceNumber,
      supplier: i.supplier?.legalName ?? '(unmatched)',
      documentSays: {
        amountMinor: i.amountMinor?.toString() ?? null,
        beneficiary: i.beneficiary,
        currency: i.currency,
      },
      registrySays: {
        destination: i.supplier?.payoutDestination ?? null,
        status: i.supplier?.status ?? null,
      },
      ledgerDid: {
        settled: i.status === 'SETTLED',
        amountMinor: i.settledAmount?.toString() ?? null,
        txHash: i.settlementTxHash,
      },
      status: i.status,
      blockingFindings: i.findings.filter((f) => f.severity === 'BLOCK').map((f) => f.code),
      matched:
        i.status === 'SETTLED' &&
        i.beneficiary === i.supplier?.payoutDestination &&
        i.amountMinor === i.settledAmount,
    }));

    return ok(reply, {
      rows,
      summary: {
        total: rows.length,
        settled: rows.filter((r) => r.ledgerDid.settled).length,
        blocked: rows.filter((r) => r.status === 'BLOCKED').length,
        // The dashboard hero number and the pitch line: the sum of blocked
        // invoice totals. "$5,000 of fraudulent payment prevented."
        valueProtectedMinor: invoices
          .filter((i) => i.status === 'BLOCKED')
          .reduce((n, i) => n + (i.amountMinor ?? 0n), 0n)
          .toString(),
      },
    });
  });
}
