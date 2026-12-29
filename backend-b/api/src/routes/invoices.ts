import { ApproveInvoiceBody, PayInvoiceBody } from '@payeeproof/shared-types';
import type { FastifyInstance } from 'fastify';
import { env } from '../env.js';
import {
  EXTRACTION_CLEAN,
  EXTRACTION_TAMPERED,
  FINDING_MISMATCH,
  INVOICE_CLEAN,
  INVOICE_TAMPERED,
  VERDICT_ALLOWED,
} from '../fixtures/index.js';
import { fail, invalid, notImplemented, ok } from '../reply.js';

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
    return notImplemented(reply, 'B5', 'Invoice upload and extraction');
  });

  app.get('/api/v1/invoices', async (req, reply) => {
    const { status, supplierId } = req.query as { status?: string; supplierId?: string };
    if (env.USE_FIXTURES) {
      let items = [INVOICE_TAMPERED, INVOICE_CLEAN];
      if (status) items = items.filter((i) => i.status === status.toUpperCase());
      if (supplierId) items = items.filter((i) => i.supplierId === supplierId);
      return ok(reply, { items, total: items.length });
    }
    return notImplemented(reply, 'B5', 'Invoice list');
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
    return notImplemented(reply, 'B5', 'Invoice detail');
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
    return notImplemented(reply, 'B5', 'Document download');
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
    return notImplemented(reply, 'B7', 'Fraud screening');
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
    return notImplemented(reply, 'B8', 'Passkey-signed approval');
  });

  app.post('/api/v1/invoices/:invoiceId/pay', async (req, reply) => {
    const body = PayInvoiceBody.safeParse(req.body ?? {});
    if (!body.success) return invalid(reply, body.error, 'Invalid payment');
    const { invoiceId } = req.params as { invoiceId: string };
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
    return notImplemented(reply, 'B8', 'Payment execution');
  });
}
