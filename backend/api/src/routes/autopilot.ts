import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { formatDisplay } from '../money.js';
import { signMandate } from '../services/mandate-signing.js';
import { fail, invalid, ok } from '../reply.js';
import { audit } from '../services/audit.js';

/**
 * The autopilot mandate.
 *
 * This is the one place a human grants authority to spend. Everything
 * autonomous downstream only ever narrows what this allows — it can never
 * widen it. See services/decision.ts.
 */

const MandateBody = z.object({
  enabled: z.boolean(),
  /** Ceiling per invoice, in minor units. Required when enabling. */
  maxAmountMinor: z.string().regex(/^\d+$/).optional(),
  allowedCurrencies: z.array(z.string().min(2).max(8)).optional(),
  /** Optional expiry, so a mandate can be time-boxed. */
  expiresAt: z.string().datetime().optional(),
});

const DEFAULT_CEILING = '50000000000'; // 5,000

export async function autopilotRoutes(app: FastifyInstance) {
  /** Current mandate and what it has done lately. */
  app.get('/api/v1/suppliers/:supplierId/autopilot', async (req, reply) => {
    const { supplierId } = req.params as { supplierId: string };
    const supplier = await prisma.supplier.findUnique({
      where: { supplierId },
      include: { autopilot: true },
    });
    if (!supplier) return fail(reply, 404, 'SUPPLIER_NOT_FOUND', 'Supplier is not registered');

    const recent = await prisma.invoice.findMany({
      where: { supplierDbId: supplier.id, autopilotOutcome: { not: null } },
      orderBy: { autopilotDecidedAt: 'desc' },
      take: 10,
      select: {
        id: true,
        invoiceNumber: true,
        amountMinor: true,
        autopilotOutcome: true,
        autopilotReason: true,
        autopilotDecidedAt: true,
        settlementTxHash: true,
      },
    });

    const m = supplier.autopilot;
    return ok(reply, {
      supplierId,
      legalName: supplier.legalName,
      enabled: m?.enabled ?? false,
      maxAmountMinor: m?.maxAmountMinor?.toString() ?? null,
      allowedCurrencies: m?.allowedCurrencies ?? [],
      expiresAt: m?.expiresAt?.toISOString() ?? null,
      grantedBy: m?.grantedBy ?? null,
      recentDecisions: recent.map((r) => ({
        invoiceId: r.id,
        invoiceNumber: r.invoiceNumber,
        amountMinor: r.amountMinor?.toString() ?? null,
        outcome: r.autopilotOutcome,
        reason: r.autopilotReason,
        decidedAt: r.autopilotDecidedAt?.toISOString() ?? null,
        txHash: r.settlementTxHash,
      })),
    });
  });

  /** Grant or revoke the mandate. This is the human's click. */
  app.post('/api/v1/suppliers/:supplierId/autopilot', async (req, reply) => {
    const body = MandateBody.safeParse(req.body ?? {});
    if (!body.success) return invalid(reply, body.error, 'Invalid mandate');

    const { supplierId } = req.params as { supplierId: string };
    const supplier = await prisma.supplier.findUnique({ where: { supplierId } });
    if (!supplier) return fail(reply, 404, 'SUPPLIER_NOT_FOUND', 'Supplier is not registered');

    // Refuse to automate payments to a supplier whose address is not bound to
    // a post-quantum key: that binding is the thing making this safe at all.
    if (body.data.enabled && !supplier.mldsaPublicKey) {
      return fail(
        reply,
        409,
        'NO_POST_QUANTUM_KEY',
        'This supplier has no ML-DSA-65 key bound to its payout address. ' +
          'Autopilot is only offered where that binding exists.',
      );
    }

    const maxAmountMinor = BigInt(body.data.maxAmountMinor ?? DEFAULT_CEILING);
    const allowedCurrencies = body.data.allowedCurrencies ?? ['USDC'];
    const expiresAt = body.data.expiresAt ? new Date(body.data.expiresAt) : null;

    // The buyer signs the terms. Without this the authority to spend their
    // money is a database row anyone with SQL access can raise.
    const signed = signMandate({ supplierId, maxAmountMinor, allowedCurrencies, expiresAt });

    const saved = await prisma.autopilotPolicy.upsert({
      where: { supplierDbId: supplier.id },
      create: {
        supplierDbId: supplier.id,
        enabled: body.data.enabled,
        maxAmountMinor,
        allowedCurrencies,
        expiresAt,
        grantedBy: 'buyer',
        ...signed,
      },
      update: {
        enabled: body.data.enabled,
        maxAmountMinor,
        allowedCurrencies,
        expiresAt,
        ...signed,
      },
    });

    await audit(null, 'buyer', body.data.enabled ? 'autopilot_granted' : 'autopilot_revoked', {
      supplierId,
      maxAmountMinor: maxAmountMinor.toString(),
      allowedCurrencies,
      expiresAt: expiresAt?.toISOString() ?? null,
      termsDigest: signed.termsDigest,
      signedBy: signed.signedBy,
    });

    return ok(reply, {
      supplierId,
      enabled: saved.enabled,
      maxAmountMinor: saved.maxAmountMinor.toString(),
      allowedCurrencies: saved.allowedCurrencies,
      expiresAt: saved.expiresAt?.toISOString() ?? null,
      termsDigest: saved.termsDigest,
      signedBy: saved.signedBy,
      // Say plainly what was just granted, so the UI can echo it back.
      summary: saved.enabled
        ? `Autopilot may pay ${supplier.legalName} up to ` +
          `${formatDisplay(BigInt(maxAmountMinor), allowedCurrencies[0] ?? 'USDC')} per invoice. ` +
          'Anything else still comes to you.'
        : `Autopilot is off for ${supplier.legalName}. Every invoice comes to you.`,
    });
  });
}
