import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The route tests assert fixture responses, so they must not depend on
    // whatever USE_FIXTURES happens to be in the developer's .env. Pin it
    // here: a test suite that passes or fails based on local configuration is
    // worse than no suite.
    env: {
      USE_FIXTURES: 'true',
      NODE_ENV: 'test',
    },
  },
});
