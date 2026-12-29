import { stellar as stellarClient } from '@stellar/mpp/charge/client';
import { stellar } from '@stellar/mpp/charge/server';
import { Keypair } from '@stellar/stellar-sdk';
import { Challenge, Credential } from 'mppx';
import { Mppx as MppxClient } from 'mppx/client';
import { Mppx, Store } from 'mppx/server';

/**
 * MPP charge-mode payment server (draft-stellar-charge-00).
 *
 * Isolated in its own package on purpose. `@stellar/mpp` 0.7.1 is built
 * against `@stellar/stellar-sdk` ^15 and `mppx` ^0.6, while the rest of
 * Backend B needs sdk ^17 for Protocol 30 and our Soroban contracts. Those
 * majors changed the XDR envelope API, so mixing them fails at runtime with
 * `txEnvelope.switch is not a function`. Keeping MPP here lets Node load both
 * SDK copies side by side, each library getting the one it was written for,
 * instead of downgrading the chain code or faking the payment.
 */

/** Minimal Redis surface, passed in so this package owns no connection. */
export interface RedisLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<unknown>;
  del(key: string): Promise<unknown>;
  watch(key: string): Promise<unknown>;
  unwatch(): Promise<unknown>;
  multi(): {
    set(key: string, value: string): unknown;
    del(key: string): unknown;
    get(key: string): unknown;
    exec(): Promise<unknown[] | null>;
  };
}

const MAX_CAS_ATTEMPTS = 16;

/**
 * Replay protection backed by Redis.
 *
 * `update` must be a linearizable compare-and-set, or a confirmed payment
 * could be redeemed twice. The callback is JavaScript so it cannot run inside
 * a Lua script; the right Redis primitive is optimistic locking — WATCH the
 * key, read, compute, MULTI/EXEC, and retry when EXEC returns null because
 * someone else wrote first. The library guarantees the callback is
 * synchronous and side-effect free, which is what makes retrying safe.
 */
function redisStore(redis: RedisLike) {
  return Store.redis({
    get: (key: string) => redis.get(key),
    set: (key: string, value: string) => redis.set(key, value),
    del: (key: string) => redis.del(key),
    async update<result>(
      key: string,
      fn: (current: string | null) => { op: string; value?: string; result: result },
    ): Promise<result> {
      for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
        await redis.watch(key);
        let current: string | null;
        try {
          current = await redis.get(key);
        } catch (e) {
          await redis.unwatch();
          throw e;
        }
        const change = fn(current);
        const tx = redis.multi();
        if (change.op === 'set') tx.set(key, change.value as string);
        else if (change.op === 'delete') tx.del(key);
        else tx.get(key); // a noop still needs EXEC to prove nobody raced us
        if ((await tx.exec()) !== null) return change.result;
      }
      throw new Error(
        `mpp replay store: ${MAX_CAS_ATTEMPTS} CAS attempts lost to contention on "${key}"`,
      );
    },
  } as never);
}

export interface ChargeServerConfig {
  /** Who receives the payment: G… or C…. */
  recipient: string;
  /** SEP-41 token contract (the USDC SAC). */
  currency: string;
  rpcUrl: string;
  /** Absolute base URL this API is reachable at; binds challenges to it. */
  realm: string;
  /** Binds challenges to their contents so forged ones are detectable. */
  secretKey?: string | undefined;
  redis: RedisLike;
  decimals?: number;
}

export interface SettledPayment {
  settled: boolean;
  payer: string | null;
  txHash: string | null;
  receipt: unknown;
  error?: string;
}

export function createChargeServer(config: ChargeServerConfig) {
  const mppx = Mppx.create({
    methods: [
      stellar({
        recipient: config.recipient,
        currency: config.currency,
        decimals: config.decimals ?? 7,
        network: 'stellar:testnet',
        rpcUrl: config.rpcUrl,
        store: redisStore(config.redis),
      }),
    ],
    secretKey: config.secretKey,
    realm: config.realm,
  });

  return {
    /**
     * A real Payment Challenge plus the WWW-Authenticate value carrying it.
     * The header is where an MPP client looks; a JSON envelope would hide it.
     */
    async challenge(amount: string, description: string) {
      const challenge = await mppx.challenge.stellar.charge({ amount, description });
      return { challenge, wwwAuthenticate: Challenge.serialize(challenge) };
    },

    /**
     * Verify AND settle the agent's credential. Pass the Authorization header
     * value with its "Payment " scheme intact — the parser expects it.
     */
    async settle(credentialHeader: string): Promise<SettledPayment> {
      try {
        const receipt = (await mppx.verifyCredential(credentialHeader)) as Record<
          string,
          unknown
        >;
        // An MPP Receipt is { method, status, timestamp, reference }, where
        // `reference` is the settled transaction hash.
        return {
          settled: receipt.status === 'success' || receipt.status === undefined,
          payer: payerOf(credentialHeader),
          txHash: (receipt.reference as string) ?? null,
          receipt,
        };
      } catch (e) {
        return {
          settled: false,
          payer: null,
          txHash: null,
          receipt: null,
          error: (e as Error).message,
        };
      }
    },
  };
}

/** The credential names its payer as did:pkh:stellar:testnet:G... */
const payerOf = (credentialHeader: string) =>
  Credential.deserialize(credentialHeader).source?.split(':').pop() ?? null;

/** The paying side: fetches a URL, and if it answers 402, pays from this account and asks again. */
export function payAndFetch(url: string, secretKey: string): Promise<Response> {
  const client = MppxClient.create({
    methods: [stellarClient({ keypair: Keypair.fromSecret(secretKey) })],
    polyfill: false,
  });
  return client.fetch(url);
}

export type ChargeServer = ReturnType<typeof createChargeServer>;
