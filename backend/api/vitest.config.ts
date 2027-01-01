import { Keypair } from '@stellar/stellar-sdk';
import { defineConfig } from 'vitest/config';

/** A throwaway wallet, always the same one. */
const testKey = (n: number) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, n)).secret();

export default defineConfig({
  test: {
    // The first import of Prisma can take more than the default 5 s on a cold, busy machine.
    testTimeout: 30_000,
    // The route tests assert fixture responses, so they must not depend on
    // whatever USE_FIXTURES happens to be in the developer's .env. Pin it
    // here: a test suite that passes or fails based on local configuration is
    // worse than no suite.
    env: {
      USE_FIXTURES: 'true',
      // The health probe talks to Soroban RPC, a remote third party. Left
      // live, the suite goes red when testnet is merely slow — the health
      // test times out under parallel load and reports protocol null. Pin the
      // chain too: a test that fails on someone else's latency teaches
      // nothing. The mocked probe still returns the real shape and
      // Protocol 30, so the assertions keep their meaning.
      MOCK_CHAIN: 'true',
      NODE_ENV: 'test',
      // Signing works on a fresh clone, and no test ever uses the keys in your .env.
      PLATFORM_SECRET_KEY: testKey(1),
      BUYER_SECRET_KEY: testKey(2),
    },
  },
});
