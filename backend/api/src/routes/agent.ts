import type { FastifyInstance } from 'fastify';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { SUPPLIER_NORTHWIND } from '../fixtures/index.js';
import { SignerMissingError } from '../chain.js';
import { chainFail, fail, ok } from '../reply.js';
import {
  buildAttestation,
  recordAgentPayment,
  signAttestation,
} from '../services/attestation.js';
import {
  AGENT_RESOURCE,
  buildChallenge,
  buyAsAgent,
  chargeRecipient,
  settleCredential,
  usdcSac,
} from '../services/mpp.js';
import { parseAmountToMinor } from '../money.js';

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
          // Only advertise what we can actually settle. x402 needs a
          // facilitator key we do not have, and @x402/* requires mppx >=0.17
          // while @stellar/mpp is built against ^0.6 — the two cannot share a
          // process. MPP charge mode needs no facilitator, which is why it is
          // the protocol implemented here.
          protocols: ['stellar.mpp'],
          settles: 'stellar.mpp',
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
   * 402-gated, with real MPP charge-mode settlement.
   *
   * No credential: answer 402 with a genuine MPP Payment Challenge, bound to
   * our secret so a later credential can be checked against a challenge we
   * actually issued.
   *
   * Credential present: verify and settle the SEP-41 transfer through
   * `broadcastCredential`, backed by a Redis replay store. A credential that
   * does not settle gets another 402, not the resource.
   */
  app.get('/api/v1/agent/supplier-verification/:supplierId', async (req, reply) => {
    const { supplierId } = req.params as { supplierId: string };
    if (!/^[0-9a-f]{64}$/.test(supplierId)) {
      return fail(reply, 422, 'VALIDATION_FAILED', 'A supplier id has 64 hex characters');
    }
    // MPP returns the credential in `Authorization: Payment <credential>`,
    // the counterpart to the WWW-Authenticate challenge we issued. x-payment
    // is accepted too, since the catalog advertises x402 alongside.
    // Pass the header through WITH its "Payment " scheme: verifyCredential
    // parses the scheme itself and rejects a bare credential.
    const authHeader = req.headers.authorization;
    const raw =
      (authHeader && /^Payment\s+/i.test(authHeader) ? authHeader : undefined) ??
      (req.headers['x-payment'] as string | undefined) ??
      (req.headers['x-payment-credential'] as string | undefined);
    const credential = raw && !/^Payment\s+/i.test(raw) ? `Payment ${raw}` : raw;

    if (!credential) {
      // A real MPP Payment Challenge, signed against our secret so we can
      // later tell that a credential answers a challenge we actually issued.
      const { challenge, wwwAuthenticate } = await buildChallenge(
        'PAYEEPROOF supplier verification attestation',
      );
      return reply
        .status(402)
        .header('www-authenticate', wwwAuthenticate)
        .header('accept-payment', 'stellar.mpp')
        .send({
          ok: false,
          error: {
            code: 'PAYMENT_REQUIRED',
            message: `Pay ${env.MPP_PRICE_USDC} USDC to receive the supplier verification attestation.`,
            details: {
              challenge,
              price: { amount: env.MPP_PRICE_USDC, currency: 'USDC' },
              network: 'stellar:testnet',
              asset: usdcSac(),
              recipient: chargeRecipient(),
              protocols: ['stellar.mpp'],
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

    // Verify AND settle the SEP-41 transfer. If this fails the agent does not
    // get the resource — that is the paywall actually working.
    const payment = await settleCredential(credential);
    if (!payment.settled) {
      return reply.status(402).send({
        ok: false,
        error: {
          code: 'PAYMENT_INVALID',
          message: 'The payment credential did not verify or settle.',
          details: { reason: payment.error },
        },
        meta: { requestId: reply.request.id },
      });
    }

    const signed = await signAttestation(await buildAttestation(supplierId));

    await recordAgentPayment({
      protocol: 'mpp',
      resource: AGENT_RESOURCE,
      payer: payment.payer ?? 'unknown',
      amountMinor: parseAmountToMinor(env.MPP_PRICE_USDC),
      txHash: payment.txHash,
      receipt: payment.receipt,
      supplierId,
    });

    return ok(reply, {
      ...signed,
      settlementVerified: true,
      payment: { protocol: 'mpp', txHash: payment.txHash, payer: payment.payer },
    });
  });

  /** The demo's AI agent makes the purchase above, paying from its own wallet. */
  app.post('/api/v1/agent/demo-purchase', async (req, reply) => {
    const { supplierId } = (req.body ?? {}) as { supplierId?: unknown };
    if (typeof supplierId !== 'string' || !/^[0-9a-f]{64}$/.test(supplierId)) {
      return fail(reply, 422, 'VALIDATION_FAILED', 'A supplier id has 64 hex characters');
    }
    try {
      const { agent, response } = await buyAsAgent(supplierId);
      const body = (await response.json()) as {
        data?: { attestation: unknown; signature: unknown; payment: { txHash: string } };
        error?: { code: string; message: string; details?: unknown };
      };
      if (!body.data) {
        return fail(reply, 409, 'PAYMENT_INVALID',
          body.error?.message ?? 'The payment did not go through.', body.error?.details);
      }
      return ok(reply, {
        agent,
        amount: env.MPP_PRICE_USDC,
        currency: 'USDC',
        txHash: body.data.payment.txHash,
        attestation: body.data.attestation,
        signature: body.data.signature,
      });
    } catch (e) {
      if (e instanceof SignerMissingError) return chainFail(reply, e);
      return fail(reply, 409, 'PAYMENT_INVALID', (e as Error).message);
    }
  });
}
