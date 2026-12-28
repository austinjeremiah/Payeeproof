import { PrismaClient } from '@prisma/client';
import { env } from './env.js';
import { probe } from './util/timeout.js';

// Prisma returns BigInt for money columns and JSON.stringify throws on it.
// Patch once, here, so every amountMinor crosses the wire as a decimal string
// exactly as 00-CONTRACT §7 specifies.
// @ts-expect-error augmenting the prototype on purpose
BigInt.prototype.toJSON = function () {
  return this.toString();
};

export const prisma = new PrismaClient({
  log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});

export async function dbHealth(timeoutMs = 3000): Promise<boolean> {
  return probe(
    async () => {
      await prisma.$queryRaw`SELECT 1`;
      return true;
    },
    timeoutMs,
    'postgres ping',
  );
}
