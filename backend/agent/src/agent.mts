/**
 * An autonomous agent buying a supplier verification attestation.
 *
 *   pnpm -F @payeeproof/api demo:agent
 *
 * Calls the gated endpoint, receives HTTP 402 with a real MPP Payment
 * Challenge, pays it with a SEP-41 transfer, and calls again with the
 * credential. The server verifies and settles the transfer before handing
 * over the attestation.
 */
import { stellar } from '@stellar/mpp/charge/client';
import { Keypair } from '@stellar/stellar-sdk';
import { Mppx } from 'mppx/client';
import { config as loadDotenv } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: resolve(here, '../../../.env') });

const API = process.env.API_BASE ?? 'http://localhost:3001/api/v1';

async function main() {
  const secret = process.env.AGENT_SECRET_KEY ?? process.env.PLATFORM_SECRET_KEY;
  if (!secret) throw new Error('set AGENT_SECRET_KEY or PLATFORM_SECRET_KEY in .env');
  const keypair = Keypair.fromSecret(secret);
  console.log('agent account:', keypair.publicKey());

  const supplierId =
    process.argv[2] ??
    (await (async () => {
      const r = await fetch(`${API}/suppliers`);
      const j = (await r.json()) as { data?: { items?: Array<{ supplierId: string }> } };
      const id = j.data?.items?.[0]?.supplierId;
      if (!id) throw new Error('no suppliers — run db:seed');
      return id;
    })());

  const url = `${API}/agent/supplier-verification/${supplierId}`;

  console.log('\n→ GET', url.replace(API, ''));
  const unpaid = await fetch(url);
  console.log('←', unpaid.status, unpaid.status === 402 ? 'Payment Required' : '');
  const challengeBody = (await unpaid.json()) as {
    error?: { details?: { challenge?: unknown; price?: { amount: string } } };
  };
  const price = challengeBody.error?.details?.price?.amount;
  console.log('   price:', price, 'USDC');

  console.log('\n→ paying the challenge with a SEP-41 transfer…');
  // The client Mppx wraps fetch: it sees the 402, builds and signs the
  // SEP-41 transfer that answers the challenge, and retries with the
  // credential attached. No manual header assembly.
  const agent = Mppx.create({
    methods: [
      stellar({
        keypair,
        onProgress: (e: { type: string; hash?: string }) =>
          console.log('   ·', e.type, e.hash ? e.hash.slice(0, 16) + '…' : ''),
      }),
    ],
    // Don't replace globalThis.fetch in a one-shot script.
    polyfill: false,
  });
  const paid = await agent.fetch(url);

  console.log('\n←', paid.status);
  const body = (await paid.json()) as Record<string, unknown>;
  console.log(JSON.stringify(body, null, 2).slice(0, 1400));
}

main().catch((e) => {
  console.error('\nagent failed:', (e as Error).message);
  process.exit(1);
});
