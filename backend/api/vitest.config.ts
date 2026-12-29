import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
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
    },
  },
});
