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
import { EXTRACT_SCRIPT, PYTHON_BIN, hasVisionModel } from '../env.js';
import { extractWithVision, type ExtractedInvoice } from '../extract/agent.js';
import { mergeExtraction } from '../extract/merge.js';
import { TEXT_ONLY_CONFIDENCE, regexExtract } from '../extract/regex.js';
import { matchSupplierInText } from '../supplier-in-text.js';

const run = promisify(execFile);

/** Every field empty, so the ones found in the text are used. */
const NO_MODEL: ExtractedInvoice = {
  invoiceNumber: null,
  supplierName: null,
  amount: null,
  currency: null,
  beneficiary: null,
  dueDate: null,
  confidence: TEXT_ONLY_CONFIDENCE,
};

export interface ExtractionJob {
  invoiceId: string;
}

/** Shell out to PyMuPDF/Tesseract and return the raw text plus which engine won. */
export async function extractText(filePath: string, mimeType: string) {
  const { stdout } = await run(PYTHON_BIN, [EXTRACT_SCRIPT, filePath, mimeType], {
    maxBuffer: 20 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout) as
    | { ok: true; engine: string; text: string; pageImages: string[]; fonts?: string[] }
    | { ok: false; error: string };
  if (!parsed.ok) throw new Error(`text extraction failed: ${parsed.error}`);
  if (parsed.engine === 'vision' && !hasVisionModel()) {
    throw new Error('this document is a picture: install Tesseract or set LLM_API_KEY to read it');
  }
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

    // If the vision model fails, the job fails and retries: we do not quietly
    // produce a weaker extraction and present it as if the model had agreed.
    // Without a key there is no model, and the capped confidence says so.
    const llm = hasVisionModel()
      ? await extractWithVision({ text: textResult.text, pageImages: textResult.pageImages ?? [] })
      : NO_MODEL;
    job.log(`${llm === NO_MODEL ? 'text only' : 'vision model'}, confidence ${llm.confidence}`);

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
    const supplierNameRaw =
      merged.supplierNameRaw ?? (await matchSupplierInText(textResult.text))?.legalName ?? null;

    const fields = {
      invoiceNumber: merged.invoiceNumber,
      supplierNameRaw,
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
