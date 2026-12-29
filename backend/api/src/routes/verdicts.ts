import type { FastifyInstance } from 'fastify';
import { env } from '../env.js';
import { VERDICT_ALLOWED } from '../fixtures/index.js';
import { chainFail, fail, ok } from '../reply.js';
import { ContractCallError } from '../services/chain-read.js';
import { readVerdict } from '../services/verdict.js';

export async function verdictRoutes(app: FastifyInstance) {
  app.get('/api/v1/verdicts/:verdictId', async (req, reply) => {
    const { verdictId } = req.params as { verdictId: string };
    if (env.USE_FIXTURES) {
      return ok(reply, { ...VERDICT_ALLOWED, verdictId });
    }
    const unknown = () => fail(reply, 404, 'VERDICT_NOT_FOUND', 'No approval has this id');
    if (!/^[0-9a-f]{64}$/i.test(verdictId)) return unknown();
    try {
      return ok(reply, await readVerdict(verdictId));
    } catch (e) {
      if (e instanceof ContractCallError && e.contractErrorCode === 17) return unknown();
      return chainFail(reply, e);
    }
  });
}
