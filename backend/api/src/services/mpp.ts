import { EXTERNAL } from '@payeeproof/contract-clients';
import { createChargeServer, payAndFetch, type ChargeServer } from '@payeeproof/mpp';
import { SignerMissingError, addressOf, agentKeypair, buyerKeypair } from '../chain.js';
import { env } from '../env.js';
import { redis } from '../queue.js';
import { inTurn } from './chain-write.js';

/**
 * Thin binding to the isolated MPP charge server (see @payeeproof/mpp for why
 * it lives in its own package).
 */

export function usdcSac(): string {
  return env.USDC_SAC_ID ?? EXTERNAL.usdc_sac;
}

/** Who gets paid. Never the platform account: it issues our test USDC, so money sent to it disappears. */
export function chargeRecipient(): string {
  const recipient = env.MPP_RECIPIENT_PUBLIC_KEY ?? addressOf(buyerKeypair);
  if (!recipient) throw new SignerMissingError('MPP_RECIPIENT_PUBLIC_KEY');
  return recipient;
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

/** Plays the AI agent: asks for a supplier check, pays the price from its own wallet, and gets the answer. */
export async function buyAsAgent(supplierId: string) {
  const agent = agentKeypair();
  const url = `http://localhost:${env.PORT}/api/v1/agent/${AGENT_RESOURCE}/${supplierId}`;
  const response = await inTurn(agent.publicKey(), () => payAndFetch(url, agent.secret()));
  return { agent: agent.publicKey(), response };
}

export type { SettledPayment } from '@payeeproof/mpp';
