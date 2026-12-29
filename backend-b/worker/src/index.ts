import { assertLlmConfigured } from './env.js';
import { extractionWorker } from './workers/extraction.js';
import { screeningWorker } from './workers/screening.js';

// Refuse to start without the vision model rather than degrade silently.
assertLlmConfigured();

const workers = [extractionWorker, screeningWorker];

for (const w of workers) {
  w.on('ready', () => console.log(`[worker] ${w.name} ready`));
  w.on('failed', (job, err) =>
    console.error(`[worker] ${w.name} job ${job?.id} failed: ${err.message}`),
  );
  w.on('completed', (job) => console.log(`[worker] ${w.name} job ${job.id} done`));
}

console.log('[worker] started:', workers.map((w) => w.name).join(', '));

async function shutdown(signal: string) {
  console.log(`[worker] ${signal}, closing`);
  await Promise.allSettled(workers.map((w) => w.close()));
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
