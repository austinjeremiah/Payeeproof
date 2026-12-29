import type { FastifyInstance } from 'fastify';
import { env } from '../env.js';
import { VERDICT_ALLOWED } from '../fixtures/index.js';
import { notImplemented, ok } from '../reply.js';

export async function verdictRoutes(app: FastifyInstance) {
  app.get('/api/v1/verdicts/:verdictId', async (req, reply) => {
    const { verdictId } = req.params as { verdictId: string };
    if (env.USE_FIXTURES) {
      return ok(reply, { ...VERDICT_ALLOWED, verdictId });
    }
    return notImplemented(reply, 'B8', 'Verdict lookup');
  });
}
