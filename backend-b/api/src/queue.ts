// Named import, not default: ioredis is CJS and under NodeNext the default
// import resolves to the module namespace, which is not constructable.
import { Redis } from 'ioredis';
import { env } from './env.js';
import { probe } from './util/timeout.js';

// maxRetriesPerRequest: null is REQUIRED by BullMQ on an ioredis connection.
// Without it the first job throws "Your redis options maxRetriesPerRequest must
// be null". Set it here even before the queues exist (phase B5) so the
// connection this file hands out is always BullMQ-safe.
export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
  lazyConnect: false,
});

// Don't let a dead Redis crash the process with an unhandled 'error' event;
// /health reports it as data instead.
redis.on('error', () => {});

export async function redisHealth(timeoutMs = 3000): Promise<boolean> {
  return probe(async () => (await redis.ping()) === 'PONG', timeoutMs, 'redis ping');
}
