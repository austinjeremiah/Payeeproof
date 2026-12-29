import type { FastifyInstance } from 'fastify';
import { env } from '../env.js';
import { notImplemented, ok } from '../reply.js';

export async function rateRoutes(app: FastifyInstance) {
  app.get('/api/v1/rates', async (req, reply) => {
    const { base = 'EUR', quote = 'USD' } = req.query as { base?: string; quote?: string };
    if (env.USE_FIXTURES) {
      return ok(reply, {
        base,
        quote,
        price: '10850000',
        decimals: 7,
        timestamp: Math.floor(Date.now() / 1000),
        // SEP-40 interface: Reflector on testnet, mock until A11 lands.
        source: 'mock-sep40',
      });
    }
    return notImplemented(reply, 'B12', 'Oracle rates');
  });
}
