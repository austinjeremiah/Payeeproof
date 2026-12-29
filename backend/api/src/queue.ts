// Named import, not default: ioredis is CJS and under NodeNext the default
// import resolves to the module namespace, which is not constructable.
import { Queue, QueueEvents } from 'bullmq';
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

export const EXTRACTION_QUEUE = 'extraction';
export const SCREENING_QUEUE = 'screening';
export const PROVING_QUEUE = 'proving';
export const CCTP_QUEUE = 'cctp';

export const extractionQueue = new Queue(EXTRACTION_QUEUE, { connection: redis });
export const screeningQueue = new Queue(SCREENING_QUEUE, { connection: redis });
export const provingQueue = new Queue(PROVING_QUEUE, { connection: redis });
export const cctpQueue = new Queue(CCTP_QUEUE, { connection: redis });

/** Lets a route wait for a job it just enqueued (used by POST /screen). */
export const extractionEvents = new QueueEvents(EXTRACTION_QUEUE, { connection: redis.duplicate() });
export const screeningEvents = new QueueEvents(SCREENING_QUEUE, { connection: redis.duplicate() });
