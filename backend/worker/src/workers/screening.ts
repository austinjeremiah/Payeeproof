import { prisma } from '@payeeproof/api/src/db.js';
import { SCREENING_QUEUE, redis } from '@payeeproof/api/src/queue.js';
import { audit } from '@payeeproof/api/src/services/audit.js';
import { paidCopyOf } from '@payeeproof/api/src/services/duplicates.js';
import { registryRead, invoiceRead } from '@payeeproof/api/src/services/chain-read.js';
import { screen, statusFromFindings, type Finding } from '@payeeproof/api/src/services/fraud.js';
import { DEFAULT_POLICY, syncSupplier } from '@payeeproof/api/src/services/suppliers.js';
import { publish } from '@payeeproof/api/src/stream.js';
import { invoiceHashOf } from '@payeeproof/mldsa';
import { Prisma } from '@prisma/client';
import { Worker } from 'bullmq';
import { matchSupplierInText } from '../supplier-in-text.js';

export interface ScreeningJob {
  invoiceId: string;
}

export const screeningWorker = new Worker<ScreeningJob>(
  SCREENING_QUEUE,
  async (job) => {
    const run = () => screenInvoice(job.data.invoiceId, (line) => void job.log(line));
    return run().catch((e) => {
      // The same invoice was screened at the same moment and got there first.
      // Look again: now this one is the duplicate.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return run();
      throw e;
    });
  },
  { connection: redis, concurrency: 2 },
);

async function screenInvoice(invoiceId: string, log: (line: string) => void) {
  const inv = await prisma.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    include: { extraction: true },
  });
  // Paid is final.
  if (inv.status === 'SETTLED') return { status: inv.status, findings: 0 };

  // 1 ── resolve the supplier: explicit id first, else the extracted name
  const matched = inv.supplierId
    ? await prisma.supplier.findUnique({
        where: { supplierId: inv.supplierId },
        include: { policy: true },
      })
    : ((await matchSupplierByName(inv.extraction?.supplierNameRaw ?? null)) ??
      (await matchSupplierInText(inv.extraction?.rawText ?? null)));

  // 2 ── read LIVE chain state. The chain is authoritative: a supplier
  //      record that was valid when we cached it may have moved since.
  let supplier = matched;
  let checkedAgainst = 'cached';
  if (matched && registryRead.available()) {
    try {
      supplier = { ...matched, ...(await syncSupplier(matched)) };
      checkedAgainst = 'live-chain';
    } catch (e) {
      log(`chain read failed, screening against cached state: ${(e as Error).message}`);
    }
  }

  // 3 ── invoice hash, and who else has it
  let invoiceHash: string | null = null;
  let duplicateOnChain = false;
  let sameInvoiceInDb = false;
  if (supplier && inv.amountMinor !== null && inv.beneficiary && inv.currency && inv.invoiceNumber) {
    invoiceHash = invoiceHashOf({
      supplierId: supplier.supplierId,
      invoiceNumber: inv.invoiceNumber,
      amountMinor: inv.amountMinor,
      currency: inv.currency,
      beneficiary: inv.beneficiary,
      dueDate: inv.dueDate ?? new Date(0),
    });
    // If we recorded it on-chain ourselves, finding it there is not a duplicate.
    duplicateOnChain = !inv.submitTxHash && (await invoiceRead.exists(invoiceHash));
    sameInvoiceInDb = Boolean(
      await prisma.invoice.findFirst({ where: { invoiceHash, id: { not: inv.id } } }),
    );
  }

  const duplicateInDb = Boolean(
    await prisma.invoice.findFirst({
      where: { docSha256: inv.docSha256, id: { not: inv.id }, createdAt: { lt: inv.createdAt } },
    }),
  );

  // 4 ── screen
  const llm = inv.extraction?.llmResponse as { ambiguousAddresses?: string[] } | null;
  const findings = screen({
    invoice: { ...inv, ambiguousAddresses: llm?.ambiguousAddresses },
    supplier,
    policy: supplier?.policy ?? DEFAULT_POLICY,
    duplicateOnChain,
    duplicateInDb,
    sameInvoiceInDb,
    numberAlreadyPaid: Boolean(await paidCopyOf(inv, supplier?.supplierId)),
    now: new Date(),
  });
  const status = statusFromFindings(findings);

  // 5 ── persist
  await prisma.$transaction([
    prisma.fraudFinding.deleteMany({ where: { invoiceDbId: inv.id } }),
    prisma.fraudFinding.createMany({ data: findings.map((f) => ({ invoiceDbId: inv.id, ...f })) }),
    prisma.invoice.updateMany({
      // It may have been paid while we were looking.
      where: { id: inv.id, status: { not: 'SETTLED' } },
      data: {
        status,
        // Two uploads can't share a hash. The first one keeps it.
        invoiceHash: sameInvoiceInDb ? null : invoiceHash,
        supplierDbId: supplier?.id ?? null,
        supplierId: supplier?.supplierId ?? inv.supplierId,
      },
    }),
  ]);

  await audit(inv.id, 'system', 'invoice_screened', {
    findings: findings.map(({ code, severity }) => ({ code, severity })),
    status,
    checkedAgainst,
  });
  await publish('invoice.screened', { invoiceId: inv.id, findings, status });

  if (status === 'BLOCKED') {
    const block = findings.find((f) => f.severity === 'BLOCK') as Finding;
    await publish('invoice.blocked', {
      invoiceId: inv.id,
      code: block.code,
      expected: block.expected,
      observed: block.observed,
    });
  }

  return { status, findings: findings.length };
}

/**
 * Fuzzy supplier match on the extracted name. Deliberately conservative: an
 * ambiguous match returns null so the engine raises UNREGISTERED_SUPPLIER
 * rather than screening against the wrong company's payout address.
 */
async function matchSupplierByName(raw: string | null) {
  if (!raw) return null;
  const candidates = await prisma.supplier.findMany({
    where: { legalName: { contains: raw.split(/[,\n]/)[0]!.trim(), mode: 'insensitive' } },
    include: { policy: true },
    take: 2,
  });
  return candidates.length === 1 ? candidates[0]! : null;
}
