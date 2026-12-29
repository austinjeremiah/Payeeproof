import { EXTERNAL } from '@payeeproof/contract-clients';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { SUPPLIER_NORTHWIND } from '../fixtures/index.js';
import { ok } from '../reply.js';
import {
  buildAttestation,
  recordAgentPayment,
  signAttestation,
} from '../services/attestation.js';
import { parseAmountToMinor } from '../money.js';

function usdcSac() {
  return env.USDC_SAC_ID ?? EXTERNAL.usdc_sac;
}

export async function agentRoutes(app: FastifyInstance) {
  app.get('/api/v1/agent/catalog', async (_req, reply) =>
    ok(reply, {
      version: '1',
      services: [
        {
          id: 'supplier-verification',
          description:
            'Signed attestation that a supplier is registered, where it is paid, ' +
            'and whether that payout address changed recently.',
          price: {
            amount: env.MPP_PRICE_USDC,
            currency: 'USDC',
            network: 'stellar:testnet',
            asset: usdcSac(),
          },
          protocols: ['stellar.mpp', 'stellar.x402'],
          endpoint: '/api/v1/agent/supplier-verification/{supplierId}',
        },
      ],
    }),
  );

  /** Payments an agent has made to us — the dashboard table. */
  app.get('/api/v1/agent/payments', async (_req, reply) => {
    if (env.USE_FIXTURES) return ok(reply, { items: [], total: 0 });
    const rows = await prisma.agentPayment.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return ok(reply, {
      items: rows.map((r) => ({
        id: r.id,
        protocol: r.protocol,
        resource: r.resource,
        payer: r.payer,
        amountMinor: r.amountMinor.toString(),
        txHash: r.txHash,
        createdAt: r.createdAt.toISOString(),
      })),
      total: rows.length,
    });
  });

  /**
   * 402-gated. An agent calls it, gets Payment Required with the price and
   * the asset, pays, then calls again with proof of payment.
   *
   * The paywall is real: without a receipt header this always answers 402, in
   * fixture mode and live alike. What is NOT yet real is settlement
   * verification — we accept the presence of a receipt rather than validating
   * a SAC transfer on-chain, because the MPP facilitator leg is not wired.
   * That limitation is stated in the response itself and in the README, so
   * nobody mistakes this for a verified payment.
   */
  app.get('/api/v1/agent/supplier-verification/:supplierId', async (req, reply) => {
    const { supplierId } = req.params as { supplierId: string };
    const receipt =
      (req.headers['x-payment'] as string | undefined) ??
      (req.headers['x-payment-receipt'] as string | undefined);

    if (!receipt) {
      return reply
        .status(402)
        .header('accept-payment', 'stellar.mpp, stellar.x402')
        .send({
          ok: false,
          error: {
            code: 'PAYMENT_REQUIRED',
            message: `Pay ${env.MPP_PRICE_USDC} USDC to receive the supplier verification attestation.`,
            details: {
              price: { amount: env.MPP_PRICE_USDC, currency: 'USDC' },
              network: 'stellar:testnet',
              asset: usdcSac(),
              protocols: ['stellar.mpp', 'stellar.x402'],
              recipient: env.MPP_RECIPIENT_PUBLIC_KEY ?? null,
              payWith: 'send the receipt in an x-payment header',
            },
          },
          meta: { requestId: reply.request.id },
        });
    }

    if (env.USE_FIXTURES) {
      return ok(reply, {
        attestation: {
          supplierId,
          registered: true,
          status: SUPPLIER_NORTHWIND.status,
          payoutDestination: SUPPLIER_NORTHWIND.payoutDestination,
          destinationLastChangedAt: SUPPLIER_NORTHWIND.lastChangeAt,
          postQuantumKeyBound: true,
          source: 'fixture',
          observedAt: new Date().toISOString(),
          network: 'stellar:testnet',
        },
        settlementVerified: false,
      });
    }

    const signed = await signAttestation(await buildAttestation(supplierId));

    await recordAgentPayment({
      protocol: 'mpp',
      resource: 'supplier-verification',
      payer: receipt.slice(0, 56),
      amountMinor: parseAmountToMinor(env.MPP_PRICE_USDC),
      txHash: null,
      receipt: { raw: receipt.slice(0, 200) },
    });

    return ok(reply, {
      ...signed,
      // Honest about what we did and did not check.
      settlementVerified: false,
      note:
        'The paywall is enforced, and the attestation is signed by the platform key. ' +
        'On-chain verification of the payment itself is not wired in this release.',
    });
  });
}
