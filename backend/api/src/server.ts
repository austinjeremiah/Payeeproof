import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import Fastify from 'fastify';
import { pathToFileURL } from 'node:url';
import { chainHealth } from './chain.js';
import { dbHealth } from './db.js';
import { env } from './env.js';
import { redisHealth } from './queue.js';
import { fail, ok } from './reply.js';
import { registerRoutes } from './routes/index.js';

export async function buildApp() {
  const app = Fastify({
    // Silent under test: request logs drown out assertion failures.
    logger:
      env.NODE_ENV === 'test'
        ? false
        : {
            level: env.LOG_LEVEL,
            transport:
              env.NODE_ENV === 'development' ? { target: 'pino-pretty' } : undefined,
          },
    bodyLimit: 25 * 1024 * 1024,
  });

  await app.register(cors, { origin: true, credentials: true });
  await app.register(multipart, {
    limits: { fileSize: 20 * 1024 * 1024, files: 1 },
  });

  app.setErrorHandler((err, _req, reply) => {
    app.log.error(err);
    if ((err as { validation?: unknown }).validation) {
      return fail(
        reply,
        422,
        'VALIDATION_FAILED',
        'Request failed validation',
        (err as { validation?: unknown }).validation,
      );
    }
    return fail(reply, 500, 'INTERNAL', (err as Error).message);
  });

  // A 404 must carry the same envelope as everything else, or Frontend's
  // typed client throws BAD_RESPONSE on a simple typo'd path.
  app.setNotFoundHandler((req, reply) =>
    fail(reply, 404, 'NOT_FOUND', `No route for ${req.method} ${req.url}`),
  );

  app.get('/api/v1/health', async (_req, reply) => {
    const [chain, db, cache] = await Promise.all([
      chainHealth(),
      dbHealth(),
      redisHealth(),
    ]);
    const healthy = chain.ok && db && cache;
    return ok(reply, {
      status: healthy ? 'healthy' : 'degraded',
      chain,
      db,
      redis: cache,
      protocol: chain.protocol,
      mockChain: env.MOCK_CHAIN,
      fixtures: env.USE_FIXTURES,
    });
  });

  await registerRoutes(app);
  return app;
}

// Only listen when run directly, so tests can import buildApp() and use
// app.inject() without binding a port.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = await buildApp();
  await app.listen({ port: env.PORT, host: '0.0.0.0' });
  app.log.info(`api on :${env.PORT}`);
}
