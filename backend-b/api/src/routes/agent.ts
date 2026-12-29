import { EXTERNAL } from '@payeeproof/contract-clients';
import type { FastifyInstance } from 'fastify';
import { env } from '../env.js';
import { SUPPLIER_NORTHWIND } from '../fixtures/index.js';
import { notImplemented, ok } from '../reply.js';

export async function agentRoutes(app: FastifyInstance) {
  app.get('/api/v1/agent/catalog', async (_req, reply) =>
    ok(reply, {
      version: '1',
      services: [
        {
          id: 'supplier-verification',
          description:
            'Signed attestation that a supplier is registered and its payout ' +
            'destination is current.',
          price: {
            amount: env.MPP_PRICE_USDC,
            currency: 'USDC',
            network: 'stellar:testnet',
            asset: EXTERNAL.usdc_sac,
          },
          protocols: ['stellar.mpp', 'stellar.x402'],
          endpoint: '/api/v1/agent/supplier-verification/{supplierId}',
        },
      ],
    }),
  );

  /**
   * 402-gated. An agent calls it, gets Payment Required, pays 0.01 USDC, then
   * calls again with proof of payment and receives the attestation.
   *
   * In fixture mode the gate is driven by the presence of an x-payment header
   * so Frontend can demo both halves of the flow; phase B9 replaces this with
   * the real MPP charge handler, which validates the SAC transfer.
   */
  app.get('/api/v1/agent/supplier-verification/:supplierId', async (req, reply) => {
    const { supplierId } = req.params as { supplierId: string };
    const paid = Boolean(req.headers['x-payment'] ?? req.headers['x-payment-receipt']);

    if (env.USE_FIXTURES) {
      if (!paid) {
        return reply
          .status(402)
          .header('accept-payment', 'stellar.mpp, stellar.x402')
          .send({
            ok: false,
            error: {
              code: 'PAYMENT_REQUIRED',
              message: 'Pay 0.01 USDC to receive the supplier verification attestation.',
              details: {
                price: { amount: env.MPP_PRICE_USDC, currency: 'USDC' },
                network: 'stellar:testnet',
                asset: EXTERNAL.usdc_sac,
                protocols: ['stellar.mpp', 'stellar.x402'],
                recipient: env.MPP_RECIPIENT_PUBLIC_KEY ?? null,
              },
            },
            meta: { requestId: reply.request.id },
          });
      }

      return ok(reply, {
        attestation: {
          supplierId,
          registered: true,
          status: SUPPLIER_NORTHWIND.status,
          payoutDestination: SUPPLIER_NORTHWIND.payoutDestination,
          destinationLastChangedAt: SUPPLIER_NORTHWIND.lastChangeAt,
          postQuantumKeyBound: SUPPLIER_NORTHWIND.mldsaPublicKey !== null,
          observedAt: new Date().toISOString(),
        },
        receipt: {
          protocol: 'mpp',
          amount: env.MPP_PRICE_USDC,
          currency: 'USDC',
          txHash: 'ae'.repeat(32),
        },
      });
    }
    return notImplemented(reply, 'B9', 'Agent payment gate');
  });
}
