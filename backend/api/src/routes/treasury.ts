import { EXTERNAL } from '@payeeproof/contract-clients';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../env.js';
import { publish } from '../stream.js';
import { chainFail, fail, invalid, ok } from '../reply.js';
import { burnForStellar, evmKey, SOURCE_CHAINS } from '../services/cctp-burn.js';
import { canReceiveCctpUsdc, fetchAttestation, mintAndForward, trustCctpUsdc } from '../services/cctp.js';
import { LEND_CURRENCY, TreasuryAmountError, moveTreasury, readTreasury } from '../services/treasury.js';
import { confidentialAvailable, confidentialBalanceOf, depositConfidential, versionMatrix } from '../services/confidential.js';

const AmountBody = z.object({ amountMinor: z.string().regex(/^\d+$/) });

const hexBytes = z.string().regex(/^(0x)?([0-9a-fA-F]{2})+$/);
const MintBody = z.object({ message: hexBytes, attestation: hexBytes });
const BurnBody = z.object({
  amountMinor: z.string().regex(/^\d+$/),
  /** The Stellar account the minted USDC should end up with. */
  recipient: z.string().regex(/^G[A-Z2-7]{55}$/, 'A Stellar account starts with G and is 56 characters'),
  /** Which testnet to burn on. The destination is always Stellar. */
  sourceChain: z.enum(SOURCE_CHAINS as [string, ...string[]]).optional(),
  /** 'fast' is attested in seconds and costs basis points; 'standard' is free and waits for finality. */
  speed: z.enum(['standard', 'fast']).optional(),
});

export async function treasuryRoutes(app: FastifyInstance) {
  app.get('/api/v1/treasury', async (_req, reply) => {
    if (env.USE_FIXTURES) {
      return ok(reply, {
        balances: [
          { currency: 'USDC', amountMinor: '124500000000' },
          { currency: LEND_CURRENCY, amountMinor: '100000000000' },
        ],
        lendCurrency: LEND_CURRENCY,
        lendableMinor: '99900000000',
        blendPosition: {
          poolId: EXTERNAL.blend_testnet_pool_v2,
          currency: LEND_CURRENCY,
          suppliedMinor: '80000000000',
          earnedMinor: '142000000',
          bTokenMinor: '79800000000',
        },
        yieldApy: 0.042,
      });
    }
    try {
      return ok(reply, await readTreasury());
    } catch (e) {
      return chainFail(reply, e);
    }
  });

  for (const kind of ['supply', 'withdraw'] as const) {
    app.post(`/api/v1/treasury/${kind}`, async (req, reply) => {
      const body = AmountBody.safeParse(req.body);
      if (!body.success) return invalid(reply, body.error, 'Invalid amount');
      if (env.USE_FIXTURES) return ok(reply, { txHash: 'f1'.repeat(32) });
      try {
        return ok(reply, await moveTreasury(kind, BigInt(body.data.amountMinor)));
      } catch (e) {
        if (e instanceof TreasuryAmountError) return fail(reply, 422, 'INVALID_AMOUNT', e.message);
        return chainFail(reply, e);
      }
    });
  }

  /**
   * Start the round trip: burn USDC on Base Sepolia for a Stellar recipient.
   * Returns the source hash, which GET /treasury/cctp/:txHash then follows.
   */
  app.post('/api/v1/treasury/cctp/burn', async (req, reply) => {
    const body = BurnBody.safeParse(req.body);
    if (!body.success) return invalid(reply, body.error, 'Invalid burn payload');
    if (env.USE_FIXTURES) {
      return ok(reply, {
        txHash: `0x${'9a'.repeat(32)}`,
        amountMinor: body.data.amountMinor,
        recipient: body.data.recipient,
        from: '0x0000000000000000000000000000000000000000',
        sourceChain: body.data.sourceChain ?? SOURCE_CHAINS[0],
        speed: body.data.speed ?? 'standard',
        maxFeeMinor: '0',
      });
    }
    if (!evmKey()) {
      return fail(reply, 503, 'EVM_SIGNER_NOT_CONFIGURED',
        'Burning needs EVM_PRIVATE_KEY set on the API. One key is the same ' +
        'address on every EVM chain, whichever source you pick.');
    }
    // Burning for an account that cannot be credited leaves the USDC in
    // limbo until somebody adds the trustline and re-mints. Refuse first.
    if (!(await canReceiveCctpUsdc(body.data.recipient).catch(() => true))) {
      return fail(reply, 409, 'RECIPIENT_CANNOT_RECEIVE',
        `${body.data.recipient} has no trustline to Circle's USDC issuer, so a mint ` +
        'would fail. POST /treasury/cctp/trustline to add one.');
    }
    try {
      const r = await burnForStellar({
        amountMinor: BigInt(body.data.amountMinor),
        recipientStrkey: body.data.recipient,
        sourceChain: body.data.sourceChain,
        speed: body.data.speed,
      });
      await publish('crosschain.burned', {
        txHash: r.txHash,
        amountMinor: r.amountMinor,
        sourceChain: r.sourceChain,
        speed: r.speed,
        recipient: r.recipient,
      });
      return ok(reply, r);
    } catch (e) {
      return fail(reply, 409, 'CCTP_BURN_FAILED', (e as Error).message);
    }
  });

  /**
   * Let the buyer hold Circle's USDC. Separate from the burn because it is a
   * one-off: an account needs the trustline once, not per transfer.
   */
  app.post('/api/v1/treasury/cctp/trustline', async (_req, reply) => {
    if (env.USE_FIXTURES) return ok(reply, { added: false, reason: 'already trusted' });
    try {
      const r = await trustCctpUsdc();
      return ok(reply, r);
    } catch (e) {
      return chainFail(reply, e);
    }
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
    if (!/^(0x)?[0-9a-fA-F]{64}$/.test(txHash)) {
      return fail(reply, 422, 'VALIDATION_FAILED', 'A transaction hash has 64 hex characters');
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
      await publish('crosschain.minted', {
        txHash: res.txHash,
        ledger: res.ledger,
        amountMinor: res.amountMinor ?? null,
      });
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
        proofSystem: 'UltraHonk, keccak transcript, non-ZK flavour. No witness-hiding claim.',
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
