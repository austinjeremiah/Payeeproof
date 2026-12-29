import { EXTERNAL } from '@payeeproof/contract-clients';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../env.js';
import { fail, invalid, notImplemented, ok } from '../reply.js';
import { fetchAttestation, mintAndForward } from '../services/cctp.js';
import { confidentialAvailable, confidentialBalanceOf, depositConfidential, versionMatrix } from '../services/confidential.js';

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
    try {
      const result = await fetchAttestation(txHash);
      return ok(reply, {
        state: result.state,
        sourceTxHash: result.sourceTxHash,
        message: result.message ?? null,
        attestation: result.attestation ?? null,
        eventNonce: result.eventNonce ?? null,
      });
    } catch (e) {
      return fail(reply, 502, 'ATTESTATION_UNAVAILABLE', (e as Error).message);
    }
  });

  app.post('/api/v1/treasury/cctp/mint', async (req, reply) => {
    const body = MintBody.safeParse(req.body);
    if (!body.success) return invalid(reply, body.error, 'Invalid mint payload');
    if (env.USE_FIXTURES) return ok(reply, { txHash: 'f3'.repeat(32) });
    try {
      const res = await mintAndForward(body.data);
      return ok(reply, { txHash: res.txHash, ledger: res.ledger });
    } catch (e) {
      return fail(reply, 409, 'CCTP_MINT_FAILED', (e as Error).message);
    }
  });

  /** Confidential balance status and the version matrix the SDK reports. */
  app.get('/api/v1/treasury/confidential', async (_req, reply) => {
    if (!confidentialAvailable()) {
      return fail(reply, 503, 'CONFIDENTIAL_UNAVAILABLE', 'Confidential contracts are not deployed');
    }
    try {
      const status = await confidentialBalanceOf();
      return ok(reply, {
        ...status,
        versions: versionMatrix(),
        // Stated here as well as in the README so nobody reading only the API
        // overclaims what this hides.
        hides: 'amounts and balances',
        doesNotHide: 'sender and recipient addresses, by design, for compliance',
        proofSystem: 'UltraHonk, keccak transcript, non-ZK flavour — no witness-hiding claim',
        audited: false,
        network: 'testnet only',
      });
    } catch (e) {
      return fail(reply, 502, 'CONFIDENTIAL_READ_FAILED', (e as Error).message);
    }
  });

  /** Move public USDC into the confidential balance (deposit, then merge). */
  app.post('/api/v1/treasury/confidential/deposit', async (req, reply) => {
    const body = AmountBody.safeParse(req.body);
    if (!body.success) return invalid(reply, body.error, 'Invalid amount');
    if (!confidentialAvailable()) {
      return fail(reply, 503, 'CONFIDENTIAL_UNAVAILABLE', 'Confidential contracts are not deployed');
    }
    try {
      // merge is not optional: an unmerged deposit is not spendable, and the
      // later failure blames the balance rather than the missing merge.
      const r = await depositConfidential(BigInt(body.data.amountMinor));
      return ok(reply, r);
    } catch (e) {
      return fail(reply, 409, 'CONFIDENTIAL_DEPOSIT_FAILED', (e as Error).message);
    }
  });
}
