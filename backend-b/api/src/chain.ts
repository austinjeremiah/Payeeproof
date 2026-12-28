import { Keypair, rpc } from '@stellar/stellar-sdk';
import { env } from './env.js';
import { withTimeout } from './util/timeout.js';

export const server = new rpc.Server(env.STELLAR_RPC_URL, {
  allowHttp: env.STELLAR_RPC_URL.startsWith('http://'),
});

export const NETWORK_PASSPHRASE = env.STELLAR_NETWORK_PASSPHRASE;

/** The platform account. Testnet only — pays fees and sponsors deploys. */
export function platformKeypair(): Keypair {
  if (!env.PLATFORM_SECRET_KEY) {
    throw new Error('PLATFORM_SECRET_KEY is not set — run scripts/bootstrap-keys.mjs');
  }
  return Keypair.fromSecret(env.PLATFORM_SECRET_KEY);
}

export type ChainHealth = {
  ok: boolean;
  protocol: number | null;
  passphrase: string | null;
  mocked?: boolean;
  /** Present only when the probe itself failed (network, timeout). */
  error?: string;
};

/**
 * A health probe must never hang the health endpoint. Soroban RPC is a remote
 * third party; bound it and report the failure as data rather than throwing.
 */
export async function chainHealth(timeoutMs = 4000): Promise<ChainHealth> {
  if (env.MOCK_CHAIN) {
    return { ok: true, protocol: 30, passphrase: NETWORK_PASSPHRASE, mocked: true };
  }
  try {
    const result = await withTimeout(
      (async () => {
        const [h, n] = await Promise.all([server.getHealth(), server.getNetwork()]);
        return { h, n };
      })(),
      timeoutMs,
      'soroban rpc probe',
    );
    return {
      ok: result.h.status === 'healthy',
      // getNetwork() reports protocolVersion as a string; the API contract
      // exposes a number.
      protocol: Number(result.n.protocolVersion),
      passphrase: result.n.passphrase,
    };
  } catch (e) {
    return {
      ok: false,
      protocol: null,
      passphrase: null,
      error: (e as Error).message,
    };
  }
}
