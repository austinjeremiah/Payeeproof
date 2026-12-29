import { EXTERNAL, NETWORK, OURS, isDeployed } from '@payeeproof/contract-clients';
import type { FastifyInstance } from 'fastify';
import { env } from '../env.js';
import { ok } from '../reply.js';

/**
 * Frontend's ONLY source of chain truth — it never reads testnet.json itself
 * (FRONTEND.md, opening paragraph). The `features` block is how the UI hides
 * what is not deployed yet, so Backend A's deploy progress unlocks UI with no
 * frontend commit.
 */
export async function configRoutes(app: FastifyInstance) {
  app.get('/api/v1/config', async (_req, reply) =>
    ok(reply, {
      network: {
        passphrase: NETWORK.passphrase,
        rpcUrl: env.STELLAR_RPC_URL,
        explorerBase: 'https://stellar.expert/explorer/testnet',
      },
      contracts: OURS,
      external: {
        // Prefer the env override: it is the SAC the services actually pay with.
        usdcSac: env.USDC_SAC_ID ?? EXTERNAL.usdc_sac,
        smartAccountWasmHash: env.SMART_ACCOUNT_WASM_HASH,
        webauthnVerifier: env.WEBAUTHN_VERIFIER_ADDRESS,
        cctpForwarder: EXTERNAL.cctp_forwarder,
        blendPool: EXTERNAL.blend_testnet_pool_v2,
      },
      features: {
        confidential: isDeployed('confidential_token'),
        proofs: isDeployed('po_range_verifier'),
        treasury: isDeployed('treasury_adapter'),
        agentPayments: Boolean(env.MPP_RECIPIENT_PUBLIC_KEY),
      },
      // Honest signalling for the UI: a demo running on fixtures or a mocked
      // chain should be able to say so rather than implying live testnet.
      mode: {
        mockChain: env.MOCK_CHAIN,
        fixtures: env.USE_FIXTURES,
        signer: env.DEMO_SIGNER_MODE,
      },
    }),
  );
}
