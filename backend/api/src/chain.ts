import { Keypair, rpc } from '@stellar/stellar-sdk';
import { env } from './env.js';
import { withTimeout } from './util/timeout.js';

export const server = new rpc.Server(env.STELLAR_RPC_URL, {
  allowHttp: env.STELLAR_RPC_URL.startsWith('http://'),
});

export const NETWORK_PASSPHRASE = env.STELLAR_NETWORK_PASSPHRASE;

/** This server can read the chain but has no key to sign this with. */
export class SignerMissingError extends Error {
  constructor(name: string) {
    super(`${name} is not set in .env. backend/contracts/scripts/seed.sh writes it.`);
  }
}

function keypairFrom(name: 'PLATFORM_SECRET_KEY' | 'BUYER_SECRET_KEY' | 'AGENT_SECRET_KEY'): Keypair {
  const secret = env[name];
  if (!secret) throw new SignerMissingError(name);
  return Keypair.fromSecret(secret);
}

/** Administers the contracts. Testnet only, like the other two. */
export const platformKeypair = () => keypairFrom('PLATFORM_SECRET_KEY');
/** The company that pays invoices. Its key stands in for the buyer's passkey in the demo. */
export const buyerKeypair = () => keypairFrom('BUYER_SECRET_KEY');
/** The demo's AI agent, which pays for supplier checks from its own wallet. */
export const agentKeypair = () => keypairFrom('AGENT_SECRET_KEY');

/** The address behind a key, or null if this server doesn't have it. */
export function addressOf(keypair: () => Keypair): string | null {
  try {
    return keypair().publicKey();
  } catch {
    return null;
  }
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
