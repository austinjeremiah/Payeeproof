import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { prisma } from '../db.js';
import { extractionQueue } from '../queue.js';
import { publish } from '../stream.js';
import { audit } from './audit.js';

/**
 * The one way an invoice enters the system.
 *
 * It arrives by upload or by email, and after this function nothing
 * downstream can tell which: the same hash, the same queue, the same
 * screening, the same three gates. A second door into a payment pipeline is
 * a second place for the checks to be skipped, so there is only one.
 *
 * What the door was gets recorded on the row, for the audit trail and so the
 * UI can say an invoice arrived by itself. It changes nothing about how the
 * invoice is treated.
 */

export type IntakeSource = 'upload' | 'email';

export interface IntakeResult {
  invoiceId: string;
  jobId: string | undefined;
  /** An earlier invoice with these exact bytes, if there is one. */
  duplicateOf: string | null;
}

export async function ingestInvoice(params: {
  bytes: Buffer;
  fileName: string;
  mimeType: string;
  source: IntakeSource;
  /** Who it came from: the sender's address for email, null for an upload. */
  sourceRef?: string | null;
  supplierId?: string | null;
  /**
   * For email: did the message survive DKIM, and is the sender the address
   * this supplier is known to invoice from. Recorded, and it authorises
   * nothing: a From header is a claim, and screening still checks the payout
   * address against the chain exactly as it does for an upload.
   */
  senderVerified?: boolean | null;
  senderNote?: string | null;
}): Promise<IntakeResult> {
  const docSha256 = createHash('sha256').update(params.bytes).digest('hex');

  // The same bytes twice means the same document. Surface it rather than
  // silently reprocessing; screening decides what it means.
  const dupe = await prisma.invoice.findFirst({ where: { docSha256 } });

  const dir = join(process.cwd(), 'uploads');
  await mkdir(dir, { recursive: true });
  const filePath = join(dir, `${docSha256}-${basename(params.fileName)}`);
  await writeFile(filePath, params.bytes);

  const invoice = await prisma.invoice.create({
    data: {
      docSha256,
      fileName: params.fileName,
      filePath,
      mimeType: params.mimeType,
      status: 'UPLOADED',
      supplierId: params.supplierId ?? null,
      source: params.source,
      sourceRef: params.sourceRef ?? null,
      senderVerified: params.senderVerified ?? null,
      senderNote: params.senderNote ?? null,
    },
  });

  const job = await extractionQueue.add(
    'extract',
    { invoiceId: invoice.id },
    { attempts: 2, backoff: { type: 'exponential', delay: 2000 } },
  );

  await audit(invoice.id, 'system', 'invoice_uploaded', {
    fileName: params.fileName,
    docSha256,
    duplicateOf: dupe?.id ?? null,
    source: params.source,
    sourceRef: params.sourceRef ?? null,
    senderVerified: params.senderVerified ?? null,
    senderNote: params.senderNote ?? null,
  });
  await publish('invoice.uploaded', {
    invoiceId: invoice.id,
    source: params.source,
    sourceRef: params.sourceRef ?? null,
    senderVerified: params.senderVerified ?? null,
    senderNote: params.senderNote ?? null,
    fileName: params.fileName,
  });

  return { invoiceId: invoice.id, jobId: job.id, duplicateOf: dupe?.id ?? null };
}
