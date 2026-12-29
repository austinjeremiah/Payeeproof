import { ApproveInvoiceBody, PayInvoiceBody } from '@payeeproof/shared-types';
import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { extractionQueue, screeningEvents, screeningQueue } from '../queue.js';
import { audit } from '../services/audit.js';
import { proofsAvailable, proveInvoiceInRange, verifyOnChain } from '../services/proof.js';
import { approveInvoice, payInvoice, simulatePayment } from '../services/settlement.js';
import { readVerdict } from '../services/verdict.js';
import { publish } from '../stream.js';
import {
  EXTRACTION_CLEAN,
  EXTRACTION_TAMPERED,
  FINDING_MISMATCH,
  INVOICE_CLEAN,
  INVOICE_TAMPERED,
  VERDICT_ALLOWED,
} from '../fixtures/index.js';
import { chainFail, fail, invalid, ok } from '../reply.js';

export async function invoiceRoutes(app: FastifyInstance) {
  /**
   * Upload. Returns immediately with UPLOADED + a jobId; extraction is async
   * (00-CONTRACT §10 rule 1) so the UI can watch fields populate.
   */
  app.post('/api/v1/invoices', async (req, reply) => {
    if (env.USE_FIXTURES) {
      // Still consume the multipart body if one was sent, so the client's
      // upload stream does not stall waiting for a reader.
      if (req.isMultipart()) {
        try {
          await req.file();
        } catch {
          /* no file part is fine in fixture mode */
        }
      }
      return ok(
        reply,
        {
          invoiceId: INVOICE_CLEAN.invoiceId,
          status: 'UPLOADED',
          jobId: 'fixture-job-1',
          duplicateOf: null,
        },
        201,
      );
    }

    const file = await req.file();
    if (!file) return fail(reply, 422, 'NO_FILE', 'Upload a PDF or image');

    const buf = await file.toBuffer();
    const docSha256 = createHash('sha256').update(buf).digest('hex');

    // Same bytes uploaded twice means the same document: surface it as a
    // signal rather than silently reprocessing.
    const dupe = await prisma.invoice.findFirst({ where: { docSha256 } });

    const dir = join(process.cwd(), 'uploads');
    await mkdir(dir, { recursive: true });
    const filePath = join(dir, `${docSha256}-${basename(file.filename)}`);
    await writeFile(filePath, buf);

    const supplierIdField = (file.fields as Record<string, unknown> | undefined)?.supplierId;
    const supplierIdValue =
      supplierIdField && typeof supplierIdField === 'object' && 'value' in supplierIdField
        ? String((supplierIdField as { value: unknown }).value)
        : null;

    const invoice = await prisma.invoice.create({
      data: {
        docSha256,
        fileName: file.filename,
        filePath,
        mimeType: file.mimetype,
        status: 'UPLOADED',
        supplierId: supplierIdValue,
      },
    });

    const job = await extractionQueue.add(
      'extract',
      { invoiceId: invoice.id },
      { attempts: 2, backoff: { type: 'exponential', delay: 2000 } },
    );

    await audit(invoice.id, 'system', 'invoice_uploaded', {
      fileName: file.filename,
      docSha256,
      duplicateOf: dupe?.id ?? null,
    });
    await publish('invoice.uploaded', { invoiceId: invoice.id });

    return ok(
      reply,
      {
        invoiceId: invoice.id,
        status: 'UPLOADED',
        jobId: job.id,
        duplicateOf: dupe?.id ?? null,
      },
      201,
    );
  });

  app.get('/api/v1/invoices', async (req, reply) => {
    const { status, supplierId } = req.query as { status?: string; supplierId?: string };
    if (env.USE_FIXTURES) {
      let items = [INVOICE_TAMPERED, INVOICE_CLEAN];
      if (status) items = items.filter((i) => i.status === status.toUpperCase());
      if (supplierId) items = items.filter((i) => i.supplierId === supplierId);
      return ok(reply, { items, total: items.length });
    }

    const page = Math.max(1, Number((req.query as { page?: string }).page ?? 1));
    const take = 50;
    const where = {
      ...(status ? { status: status.toUpperCase() as never } : {}),
      ...(supplierId ? { supplierId } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.invoice.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * take,
        take,
      }),
      prisma.invoice.count({ where }),
    ]);
    return ok(reply, { items: rows.map(toInvoiceDto), total });
  });

  app.get('/api/v1/invoices/:invoiceId', async (req, reply) => {
    const { invoiceId } = req.params as { invoiceId: string };
    if (env.USE_FIXTURES) {
      const tampered = invoiceId === INVOICE_TAMPERED.invoiceId;
      return ok(reply, {
        ...(tampered ? INVOICE_TAMPERED : INVOICE_CLEAN),
        findings: tampered ? [FINDING_MISMATCH] : [],
        extraction: tampered ? EXTRACTION_TAMPERED : EXTRACTION_CLEAN,
        verdict: tampered ? null : VERDICT_ALLOWED,
      });
    }

    const inv = await prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: { extraction: true, findings: { orderBy: { createdAt: 'asc' } } },
    });
    if (!inv) return fail(reply, 404, 'INVOICE_NOT_FOUND', 'Invoice not found');

    return ok(reply, {
      ...toInvoiceDto(inv),
      findings: inv.findings.map((f) => ({
        findingId: f.id,
        code: f.code,
        severity: f.severity,
        expected: f.expected,
        observed: f.observed,
        detail: f.detail,
      })),
      extraction: inv.extraction
        ? {
            invoiceNumber: inv.extraction.invoiceNumber,
            supplierNameRaw: inv.extraction.supplierNameRaw,
            amountRaw: inv.extraction.amountRaw,
            amountMinor: inv.extraction.amountMinor?.toString() ?? null,
            currency: inv.extraction.currency,
            beneficiary: inv.extraction.beneficiary,
            dueDate: inv.extraction.dueDate?.toISOString().slice(0, 10) ?? null,
            confidence: inv.extraction.confidence,
            engine: inv.extraction.engine,
          }
        : null,
      verdict: inv.verdictId ? await readVerdict(inv.verdictId).catch(() => null) : null,
    });
  });

  app.get('/api/v1/invoices/:invoiceId/document', async (_req, reply) => {
    if (env.USE_FIXTURES) {
      // A tiny valid PDF, so the UI's preview pane has real bytes to render
      // instead of erroring on an empty body.
      const pdf = Buffer.from(
        'JVBERi0xLjQKMSAwIG9iago8PC9UeXBlL0NhdGFsb2cvUGFnZXMgMiAwIFI+PgplbmRvYmoKMiAw' +
          'IG9iago8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PgplbmRvYmoKMyAwIG9iago8' +
          'PC9UeXBlL1BhZ2UvUGFyZW50IDIgMCBSL01lZGlhQm94WzAgMCA2MTIgNzkyXT4+CmVuZG9iagp0' +
          'cmFpbGVyCjw8L1Jvb3QgMSAwIFI+Pg==',
        'base64',
      );
      return reply
        .header('content-type', 'application/pdf')
        .header('content-disposition', `inline; filename="${INVOICE_CLEAN.fileName}"`)
        .send(pdf);
    }

    const { invoiceId } = _req.params as { invoiceId: string };
    const inv = await prisma.invoice.findUnique({ where: { id: invoiceId } });
    if (!inv) return fail(reply, 404, 'INVOICE_NOT_FOUND', 'Invoice not found');
    try {
      const bytes = await readFile(inv.filePath);
      return reply
        .header('content-type', inv.mimeType || 'application/octet-stream')
        .header('content-disposition', `inline; filename="${inv.fileName}"`)
        .send(bytes);
    } catch {
      return fail(reply, 410, 'DOCUMENT_GONE', 'The stored document is no longer on disk');
    }
  });

  app.post('/api/v1/invoices/:invoiceId/screen', async (req, reply) => {
    const { invoiceId } = req.params as { invoiceId: string };
    if (env.USE_FIXTURES) {
      const tampered = invoiceId === INVOICE_TAMPERED.invoiceId;
      return ok(reply, {
        status: tampered ? 'BLOCKED' : 'VERIFIED',
        findings: tampered ? [FINDING_MISMATCH] : [],
      });
    }

    const exists = await prisma.invoice.findUnique({ where: { id: invoiceId } });
    if (!exists) return fail(reply, 404, 'INVOICE_NOT_FOUND', 'Invoice not found');

    // Paid is final. Screening it again would call it a duplicate of itself.
    if (exists.status === 'SETTLED') {
      return fail(reply, 409, 'INVOICE_ALREADY_SETTLED', 'This invoice has already been paid.');
    }

    const job = await screeningQueue.add('screen', { invoiceId });
    try {
      await job.waitUntilFinished(screeningEvents, 30_000);
    } catch (e) {
      return fail(reply, 504, 'SCREENING_TIMEOUT', (e as Error).message);
    }

    const inv = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      include: { findings: { orderBy: { createdAt: 'asc' } } },
    });
    return ok(reply, {
      status: inv.status,
      findings: inv.findings.map((f) => ({
        findingId: f.id,
        code: f.code,
        severity: f.severity,
        expected: f.expected,
        observed: f.observed,
        detail: f.detail,
      })),
    });
  });

  app.post('/api/v1/invoices/:invoiceId/approve', async (req, reply) => {
    const body = ApproveInvoiceBody.safeParse(req.body ?? {});
    if (!body.success) return invalid(reply, body.error, 'Invalid approval');
    const { invoiceId } = req.params as { invoiceId: string };
    if (env.USE_FIXTURES) {
      if (invoiceId === INVOICE_TAMPERED.invoiceId) {
        // Approving a blocked invoice must fail with the exact code the UI
        // has copy for (00-CONTRACT §12, code 12).
        return fail(
          reply,
          409,
          'BENEFICIARY_MISMATCH',
          'The invoice pays an address this supplier never authorised.',
        );
      }
      return ok(reply, {
        verdictId: VERDICT_ALLOWED.verdictId,
        status: 'APPROVED',
        txHash: '2579f29c06ed7cf4f872b186c52182e164ca35f4f33c4e9930837be0e7415675',
      });
    }
    const exists = await prisma.invoice.findUnique({ where: { id: invoiceId } });
    if (!exists) return fail(reply, 404, 'INVOICE_NOT_FOUND', 'Invoice not found');
    if (exists.status === 'BLOCKED') {
      const blocking = await prisma.fraudFinding.findFirst({
        where: { invoiceDbId: invoiceId, severity: 'BLOCK' },
      });
      return fail(reply, 409, blocking?.code ?? 'BENEFICIARY_MISMATCH',
        blocking?.detail ?? 'This invoice is blocked.',
        { expected: blocking?.expected, observed: blocking?.observed });
    }
    if (exists.status === 'SETTLED') {
      return fail(reply, 409, 'INVOICE_ALREADY_SETTLED', 'This invoice has already been paid.');
    }
    if (exists.status !== 'VERIFIED' && exists.status !== 'APPROVED' && exists.status !== 'SETTLEMENT_FAILED') {
      return fail(reply, 409, 'NOT_SCREENED', 'Screen this invoice before approving it.', {
        status: exists.status,
      });
    }
    const warnings = await prisma.fraudFinding.findMany({
      where: { invoiceDbId: invoiceId, severity: 'WARN' },
    });
    if (warnings.length && body.data.confirmText !== 'APPROVE') {
      return fail(reply, 409, 'CONFIRMATION_REQUIRED',
        'Screening raised a warning. Send confirmText "APPROVE" to approve anyway.',
        { warnings: warnings.map((w) => w.code) });
    }
    try {
      const r = await approveInvoice(invoiceId);
      if (!r.allowed) {
        return fail(reply, 409, r.reason,
          `The on-chain policy refused this invoice (reason: ${r.reason}).`,
          { verdictId: r.verdictId, reason: r.reason, txHash: r.txHash });
      }
      return ok(reply, { verdictId: r.verdictId, status: 'APPROVED', txHash: r.txHash });
    } catch (e) {
      return chainFail(reply, e);
    }
  });

  /**
   * Prove the invoice total sits inside a purchase-order band without
   * revealing it, then have the deployed verifier check the proof.
   */
  app.post('/api/v1/invoices/:invoiceId/prove', async (req, reply) => {
    const { invoiceId } = req.params as { invoiceId: string };
    const body = (req.body ?? {}) as { poMinMinor?: string; poMaxMinor?: string };

    if (!proofsAvailable()) {
      return fail(reply, 503, 'PROOFS_UNAVAILABLE', 'po_range_verifier is not deployed');
    }
    const inv = await prisma.invoice.findUnique({ where: { id: invoiceId } });
    if (!inv) return fail(reply, 404, 'INVOICE_NOT_FOUND', 'Invoice not found');
    if (!inv.invoiceHash || inv.amountMinor === null) {
      return fail(reply, 409, 'NOT_EXTRACTED', 'Screen the invoice before proving it');
    }

    try {
      const bundle = await proveInvoiceInRange({
        amountMinor: inv.amountMinor,
        invoiceHashHex: inv.invoiceHash,
        poMinMinor: BigInt(body.poMinMinor ?? '10000000000'),
        poMaxMinor: BigInt(body.poMaxMinor ?? '100000000000'),
      });
      const onChain = await verifyOnChain(bundle);
      await audit(invoiceId, 'system', 'proof_verified', {
        verifiedOnChain: onChain.verified,
        ms: bundle.ms,
      });
      return ok(reply, {
        verifiedLocally: bundle.verifiedLocally,
        verifiedOnChain: onChain.verified,
        proofBytes: bundle.proofBytes,
        ms: bundle.ms,
        commitment: bundle.commitment,
        publicInputs: bundle.publicInputs,
        // The amount is deliberately absent: that is the point.
      });
    } catch (e) {
      return fail(reply, 422, 'PROOF_FAILED', (e as Error).message);
    }
  });

  app.post('/api/v1/invoices/:invoiceId/pay', async (req, reply) => {
    const body = PayInvoiceBody.safeParse(req.body ?? {});
    if (!body.success) return invalid(reply, body.error, 'Invalid payment');
    const { invoiceId } = req.params as { invoiceId: string };
    // Approving records the amount publicly, so paying it privately afterwards
    // would hide nothing. Refuse rather than pay in the open under that name.
    if (body.data.mode === 'confidential') {
      return fail(reply, 409, 'CONFIDENTIAL_UNAVAILABLE',
        'This app does not send private payments yet. Nothing was paid.');
    }
    if (env.USE_FIXTURES) {
      if (invoiceId === INVOICE_TAMPERED.invoiceId) {
        return fail(
          reply,
          409,
          'BENEFICIARY_MISMATCH',
          'The invoice pays an address this supplier never authorised.',
          {
            // What the UI shows in "The chain refuses it too".
            simulation: 'HostError: Error(Contract, #12)',
            expected: FINDING_MISMATCH.expected,
            observed: FINDING_MISMATCH.observed,
          },
        );
      }
      return ok(reply, {
        txHash: '2579f29c06ed7cf4f872b186c52182e164ca35f4f33c4e9930837be0e7415675',
        status: 'SETTLED',
        mode: body.data.mode,
      });
    }
    const exists = await prisma.invoice.findUnique({ where: { id: invoiceId } });
    if (!exists) return fail(reply, 404, 'INVOICE_NOT_FOUND', 'Invoice not found');

    if (!exists.verdictId) {
      return fail(reply, 409, 'VERDICT_NOT_FOUND',
        'This invoice has no approval. Approve it before paying.',
        { status: exists.status });
    }

    // Always show what the chain would do before moving money. A failing
    // simulation is how the block becomes visible (see settlement.ts).
    try {
      await simulatePayment(invoiceId);
    } catch (e) {
      return chainFail(reply, e, { simulation: (e as Error).message });
    }
    try {
      const r = await payInvoice(invoiceId);
      return ok(reply, { txHash: r.txHash, status: 'SETTLED', amountMinor: r.amountMinor,
        mode: body.data.mode });
    } catch (e) {
      return chainFail(reply, e);
    }
  });
}

/** Prisma row -> the Invoice shape in 00-CONTRACT §7 / shared-types. */
function toInvoiceDto(i: {
  id: string; invoiceHash: string | null; supplierId: string | null;
  invoiceNumber: string | null; amountMinor: bigint | null; currency: string | null;
  beneficiary: string | null; dueDate: Date | null; docSha256: string;
  fileName: string; status: string; verdictId: string | null;
  settlementTxHash: string | null; createdAt: Date;
  autopilotOutcome?: string | null; autopilotReason?: string | null;
  autopilotDecidedAt?: Date | null;
}) {
  return {
    invoiceId: i.id,
    invoiceHash: i.invoiceHash,
    supplierId: i.supplierId,
    invoiceNumber: i.invoiceNumber,
    amountMinor: i.amountMinor?.toString() ?? null,
    currency: i.currency,
    beneficiary: i.beneficiary,
    dueDate: i.dueDate?.toISOString().slice(0, 10) ?? null,
    docSha256: i.docSha256,
    fileName: i.fileName,
    status: i.status,
    verdictId: i.verdictId,
    settlementTxHash: i.settlementTxHash,
    createdAt: i.createdAt.toISOString(),
    autopilot: i.autopilotOutcome
      ? {
          outcome: i.autopilotOutcome,
          reason: i.autopilotReason ?? null,
          decidedAt: i.autopilotDecidedAt?.toISOString() ?? null,
        }
      : null,
  };
}
