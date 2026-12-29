import { prisma } from '@payeeproof/api/src/db.js';
import { parseAmountToMinor } from '@payeeproof/api/src/money.js';
import {
  EXTRACTION_QUEUE,
  SCREENING_QUEUE,
  redis,
  screeningQueue,
} from '@payeeproof/api/src/queue.js';
import { publish } from '@payeeproof/api/src/stream.js';
import { Worker } from 'bullmq';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { EXTRACT_SCRIPT, PYTHON_BIN } from '../env.js';
import { extractWithVision } from '../extract/agent.js';
import { mergeExtraction } from '../extract/merge.js';
import { regexExtract } from '../extract/regex.js';

const run = promisify(execFile);

export interface ExtractionJob {
  invoiceId: string;
}

/** Shell out to PyMuPDF/Tesseract and return the raw text plus which engine won. */
export async function extractText(filePath: string, mimeType: string) {
  const { stdout } = await run(PYTHON_BIN, [EXTRACT_SCRIPT, filePath, mimeType], {
    maxBuffer: 20 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout) as
    | { ok: true; engine: string; text: string; pageImages: string[] }
    | { ok: false; error: string };
  if (!parsed.ok) throw new Error(`text extraction failed: ${parsed.error}`);
  return parsed;
}

export const extractionWorker = new Worker<ExtractionJob>(
  EXTRACTION_QUEUE,
  async (job) => {
    const { invoiceId } = job.data;
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });

    await publish('invoice.extracting', { invoiceId, step: 'ocr' });
    const textResult = await extractText(inv.filePath, inv.mimeType);

    await publish('invoice.extracting', { invoiceId, step: 'llm' });
    const rx = regexExtract(textResult.text);

    // The vision model is required. If it fails, the job fails and retries —
    // we do not quietly produce a lower-quality extraction and present it as
    // if the model had agreed with it.
    const llm = await extractWithVision({
      text: textResult.text,
      pageImages: textResult.pageImages ?? [],
    });
    job.log(`vision model returned confidence ${llm.confidence}`);

    await publish('invoice.extracting', { invoiceId, step: 'normalise' });
    const merged = mergeExtraction(llm, rx);

    let amountMinor: bigint | null = null;
    if (merged.amountRaw) {
      try {
        amountMinor = parseAmountToMinor(merged.amountRaw);
      } catch {
        // Leave null — the fraud engine raises AMOUNT_OVER_POLICY for an
        // unreadable total rather than guessing a number.
      }
    }

    const dueDate = merged.dueDate ? safeDate(merged.dueDate) : null;

    const fields = {
      invoiceNumber: merged.invoiceNumber,
      supplierNameRaw: merged.supplierNameRaw,
      amountRaw: merged.amountRaw,
      amountMinor,
      currency: merged.currency,
      beneficiary: merged.beneficiary,
      dueDate,
      confidence: merged.confidence,
      engine: textResult.engine,
    };

    await prisma.extraction.upsert({
      where: { invoiceDbId: invoiceId },
      create: {
        invoiceDbId: invoiceId,
        ...fields,
        rawText: textResult.text.slice(0, 50_000),
        llmResponse: { ...llm, ambiguousAddresses: merged.ambiguousAddresses, addressDisagreement: merged.addressDisagreement },
      },
      update: {
        ...fields,
        rawText: textResult.text.slice(0, 50_000),
        llmResponse: { ...llm, ambiguousAddresses: merged.ambiguousAddresses, addressDisagreement: merged.addressDisagreement },
      },
    });

    await prisma.invoice.update({
      where: { id: invoiceId },
      data: {
        status: 'EXTRACTED',
        invoiceNumber: merged.invoiceNumber,
        amountMinor,
        currency: merged.currency,
        beneficiary: merged.beneficiary,
        dueDate,
      },
    });

    await publish('invoice.extracted', { invoiceId, extraction: { ...fields, amountMinor: amountMinor?.toString() ?? null } });
    await screeningQueue.add('screen', { invoiceId });
    return { ok: true, engine: textResult.engine };
  },
  { connection: redis, concurrency: 2 },
);

extractionWorker.on('failed', async (job, err) => {
  if (!job) return;
  await prisma.invoice
    .update({ where: { id: job.data.invoiceId }, data: { status: 'EXTRACTION_FAILED' } })
    .catch(() => {});
  await publish('invoice.extraction_failed', {
    invoiceId: job.data.invoiceId,
    error: err.message,
  });
});

/** An unparseable date must not throw and fail the whole extraction. */
function safeDate(s: string): Date | null {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

export { SCREENING_QUEUE };
