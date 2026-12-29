import { EXTERNAL } from '@payeeproof/contract-clients';
import { createChargeServer, type ChargeServer } from '@payeeproof/mpp';
import { platformKeypair } from '../chain.js';
import { env } from '../env.js';
import { redis } from '../queue.js';

/**
 * Thin binding to the isolated MPP charge server (see @payeeproof/mpp for why
 * it lives in its own package).
 */

export function usdcSac(): string {
  return env.USDC_SAC_ID ?? EXTERNAL.usdc_sac;
}

/** Who gets paid. Falls back to the platform account so the demo works unset. */
export function chargeRecipient(): string {
  if (env.MPP_RECIPIENT_PUBLIC_KEY) return env.MPP_RECIPIENT_PUBLIC_KEY;
  return platformKeypair().publicKey();
}

export const AGENT_REALM = process.env.MPP_REALM ?? `http://localhost:${env.PORT}`;
export const AGENT_RESOURCE = 'supplier-verification';

let server: ChargeServer | null = null;

function charge(): ChargeServer {
  if (!server) {
    server = createChargeServer({
      recipient: chargeRecipient(),
      currency: usdcSac(),
      rpcUrl: env.STELLAR_RPC_URL,
      realm: AGENT_REALM,
      secretKey: env.PLATFORM_SECRET_KEY,
      redis: redis as never,
    });
  }
  return server;
}

export async function buildChallenge(description: string) {
  return charge().challenge(env.MPP_PRICE_USDC, description);
}

export async function settleCredential(credentialHeader: string) {
  return charge().settle(credentialHeader);
}

export type { SettledPayment } from '@payeeproof/mpp';
