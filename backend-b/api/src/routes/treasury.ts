import { EXTERNAL } from '@payeeproof/contract-clients';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../env.js';
import { invalid, notImplemented, ok } from '../reply.js';

const AmountBody = z.object({ amountMinor: z.string().regex(/^\d+$/) });

const MintBody = z.object({
  message: z.string().min(2),
  attestation: z.string().min(2),
});

export async function treasuryRoutes(app: FastifyInstance) {
  app.get('/api/v1/treasury', async (_req, reply) => {
    if (env.USE_FIXTURES) {
      return ok(reply, {
        balances: { usdcMinor: '124500000000', xlmMinor: '100000000000' },
        blendPosition: {
          pool: EXTERNAL.blend_testnet_pool_v2,
          suppliedMinor: '80000000000',
          earnedMinor: '142000000',
          bTokenMinor: '79800000000',
        },
        yieldApy: 4.2,
      });
    }
    return notImplemented(reply, 'B12', 'Treasury balances');
  });

  app.post('/api/v1/treasury/supply', async (req, reply) => {
    const body = AmountBody.safeParse(req.body);
    if (!body.success) return invalid(reply, body.error, 'Invalid amount');
    if (env.USE_FIXTURES) return ok(reply, { txHash: 'f1'.repeat(32) });
    return notImplemented(reply, 'B12', 'Blend supply');
  });

  app.post('/api/v1/treasury/withdraw', async (req, reply) => {
    const body = AmountBody.safeParse(req.body);
    if (!body.success) return invalid(reply, body.error, 'Invalid amount');
    if (env.USE_FIXTURES) return ok(reply, { txHash: 'f2'.repeat(32) });
    return notImplemented(reply, 'B12', 'Blend withdraw');
  });

  app.get('/api/v1/treasury/cctp/:txHash', async (req, reply) => {
    const { txHash } = req.params as { txHash: string };
    if (env.USE_FIXTURES) {
      return ok(reply, {
        state: 'complete',
        sourceTxHash: txHash,
        attestation: `0x${'ab'.repeat(32)}`,
        message: `0x${'cd'.repeat(64)}`,
      });
    }
    return notImplemented(reply, 'B12', 'CCTP attestation polling');
  });

  app.post('/api/v1/treasury/cctp/mint', async (req, reply) => {
    const body = MintBody.safeParse(req.body);
    if (!body.success) return invalid(reply, body.error, 'Invalid mint payload');
    if (env.USE_FIXTURES) return ok(reply, { txHash: 'f3'.repeat(32) });
    return notImplemented(reply, 'B12', 'CCTP mint_and_forward');
  });
}
