import { hasVisionModel } from './env.js';
import { startMailbox } from './mailbox/watch.js';
import { extractionWorker } from './workers/extraction.js';
import { screeningWorker } from './workers/screening.js';

if (!hasVisionModel()) {
  console.warn(
    '\n! LLM_API_KEY is not set, so invoices are read without the AI vision model.\n' +
      '  Only PDFs with real text work, and confidence is capped. Scans need a key in .env.\n',
  );
}

const workers = [extractionWorker, screeningWorker];

for (const w of workers) {
  w.on('ready', () => console.log(`[worker] ${w.name} ready`));
  w.on('failed', (job, err) =>
    console.error(`[worker] ${w.name} job ${job?.id} failed: ${err.message}`),
  );
  w.on('completed', (job) => console.log(`[worker] ${w.name} job ${job.id} done`));
}

const stopMailbox = startMailbox();

console.log('[worker] started:', workers.map((w) => w.name).join(', '));

async function shutdown(signal: string) {
  console.log(`[worker] ${signal}, closing`);
  stopMailbox();
  await Promise.allSettled(workers.map((w) => w.close()));
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
