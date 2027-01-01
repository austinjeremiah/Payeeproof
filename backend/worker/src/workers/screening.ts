import { prisma } from '@payeeproof/api/src/db.js';
import { SCREENING_QUEUE, redis } from '@payeeproof/api/src/queue.js';
import { audit } from '@payeeproof/api/src/services/audit.js';
import { paidCopyOf } from '@payeeproof/api/src/services/duplicates.js';
import { registryRead, invoiceRead } from '@payeeproof/api/src/services/chain-read.js';
import { screen, statusFromFindings, type Finding } from '@payeeproof/api/src/services/fraud.js';
import { DEFAULT_POLICY, syncSupplier } from '@payeeproof/api/src/services/suppliers.js';
import { runAutopilot } from '@payeeproof/api/src/services/autopilot.js';
import { assessRisk } from '../extract/risk.js';
import { extractText } from './extraction.js';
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
  await publish('invoice.screened', {
    invoiceId: inv.id,
    findings,
    status,
    // The two addresses, so the live view can show the comparison that was
    // actually made rather than asserting that one happened. On a clean
    // invoice they are the same string, which is the point.
    registrySays: supplier?.payoutDestination ?? null,
    invoiceSays: inv.beneficiary ?? null,
    supplier: supplier?.legalName ?? null,
    // 'live-chain' when the registry was read from Stellar for this screening.
    checkedAgainst,
  });

  if (status === 'BLOCKED') {
    const block = findings.find((f) => f.severity === 'BLOCK') as Finding;
    await publish('invoice.blocked', {
      invoiceId: inv.id,
      code: block.code,
      expected: block.expected,
      observed: block.observed,
    });
  }

  // The risk analyst forms an INDEPENDENT opinion. It is deliberately not
  // told whether the checks above passed — knowing would anchor it. Its only
  // power is to veto; see backend/api/src/services/decision.ts.
  const assessment = await assessRisk({
    extraction: {
      invoiceNumber: inv.invoiceNumber,
      amountRaw: inv.extraction?.amountRaw ?? null,
      amountMinor: inv.amountMinor?.toString() ?? null,
      currency: inv.currency,
      dueDate: inv.dueDate?.toISOString().slice(0, 10) ?? null,
      supplierNameRaw: inv.extraction?.supplierNameRaw ?? null,
    },
    text: inv.extraction?.rawText ?? '',
    // Two of its codes are about how the page LOOKS — a pasted-in remittance
    // block, a line of text off the grid. Without the image those codes can
    // never fire, and the vision model is the only part of this that could
    // catch a forgery the text layer renders faithfully.
    ...(await pageLookFor(inv.filePath, inv.mimeType)),
    history: supplier ? await historyFor(supplier.id, supplier.legalName, inv.id) : null,
  })
    .then((r) => ({ ...r, available: true }))
    .catch((e) => {
      // Unreachable model means HOLD, never pay.
      console.error('[risk] unavailable:', (e as Error).message);
      return { risk: 'LOW' as const, signals: [], reasoning: 'risk agent unavailable', available: false };
    });

  await prisma.extraction.update({
    where: { invoiceDbId: inv.id },
    data: {
      llmResponse: {
        ...((inv.extraction?.llmResponse as object) ?? {}),
        risk: assessment,
      },
    },
  }).catch(() => {});
  await publish('invoice.risk_assessed', {
    invoiceId: inv.id,
    risk: assessment.risk,
    signals: assessment.signals,
    reasoning: assessment.reasoning,
  });

  // Autopilot runs last, on the screened result. It decides nothing itself:
  // decision.ts combines the human's mandate, these findings and the risk
  // agent's opinion, and money moves only if all three agree.
  console.log(`[autopilot] evaluating ${inv.id} (status ${status})`);
  const auto = await runAutopilot(inv.id).catch((e) => {
    // A failure here must never change the screening result: the invoice
    // simply stays for a human.
    console.error('[autopilot] failed, invoice left for a human:', (e as Error).message);
    return null;
  });

  console.log(`[autopilot] ${inv.id} → ${auto?.decision?.outcome ?? 'not-run'}${auto?.payTx ? ' paid ' + auto.payTx.slice(0, 12) : ''}`);
  return {
    status,
    findings: findings.length,
    autopilot: auto?.decision?.outcome ?? 'not-run',
    paidTx: auto?.payTx ?? null,
  };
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

/**
 * Re-render the page for the risk analyst. Extraction rendered it too, but
 * that was a different job and the pixels were not kept; re-rendering costs
 * a subprocess and keeps us from storing megabytes of PNG per invoice.
 * A failure here must not fail screening — it only narrows what the analyst
 * can see, and decision.ts already treats a quieter analyst as no licence to
 * pay.
 */
async function pageLookFor(
  filePath: string,
  mimeType: string,
): Promise<{ pageImages: string[]; fonts: string[] }> {
  try {
    const r = await extractText(filePath, mimeType);
    // The fonts come from the same subprocess as the pixels. They are what
    // lets a claim about how the page looks be checked rather than believed:
    // a document drawn in one typeface cannot have a block set in another.
    return { pageImages: r.pageImages ?? [], fonts: r.fonts ?? [] };
  } catch (e) {
    console.warn('[risk] could not render the page:', (e as Error).message);
    return { pageImages: [], fonts: [] };
  }
}

/**
 * What this supplier has invoiced us BEFORE this one — context a rule cannot
 * hold. `exceptInvoiceDbId` is the invoice under review: it must be excluded,
 * or the agent compares the invoice against itself and every first invoice
 * looks both perfectly average and suspiciously recent.
 */
async function historyFor(supplierDbId: string, legalName: string, exceptInvoiceDbId: string) {
  const [agg, last] = await Promise.all([
    prisma.invoice.aggregate({
      where: { supplierDbId, amountMinor: { not: null }, id: { not: exceptInvoiceDbId } },
      _count: true,
      _avg: { amountMinor: true },
      _max: { amountMinor: true },
    }),
    prisma.invoice.findFirst({
      where: { supplierDbId, id: { not: exceptInvoiceDbId } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, currency: true },
    }),
  ]);
  const round = (v: unknown) => (v === null || v === undefined ? null : String(Math.round(Number(v))));
  return {
    legalName,
    invoiceCount: agg._count,
    averageAmountMinor: round(agg._avg.amountMinor),
    largestAmountMinor: round(agg._max.amountMinor),
    lastInvoiceReceivedAt: last?.createdAt.toISOString().slice(0, 10) ?? null,
    usualCurrency: last?.currency ?? null,
  };
}
