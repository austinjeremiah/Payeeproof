import { requireContract } from '@payeeproof/contract-clients';
import { nativeToScVal } from '@stellar/stellar-sdk';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../env.js';
import { chainFail, invalid, ok } from '../reply.js';
import { simulateRead } from '../services/chain-read.js';

const RateQuery = z.object({
  base: z.string().regex(/^[A-Za-z]{2,12}$/).default('EUR'),
  quote: z.enum(['USD', 'USDC']).default('USD'),
});

export async function rateRoutes(app: FastifyInstance) {
  app.get('/api/v1/rates', async (req, reply) => {
    const query = RateQuery.safeParse(req.query);
    if (!query.success) return invalid(reply, query.error, 'Rates are quoted in USD');
    const base = query.data.base.toUpperCase();
    const { quote } = query.data;
    if (env.USE_FIXTURES) {
      return ok(reply, {
        base,
        quote,
        price: '10850000',
        decimals: 7,
        timestamp: Math.floor(Date.now() / 1000),
        source: 'mock-sep40',
      });
    }
    try {
      const [price, decimals, timestamp] = await simulateRead<[bigint, number, bigint]>(
        requireContract('oracle_adapter'),
        'price_of',
        [nativeToScVal(base, { type: 'symbol' })],
      );
      return ok(reply, {
        base,
        quote,
        price: String(price),
        decimals,
        timestamp: Number(timestamp),
        source: 'reflector',
      });
    } catch (e) {
      return chainFail(reply, e);
    }
  });
}
