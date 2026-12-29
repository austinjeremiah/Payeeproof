import { prisma } from '@payeeproof/api/src/db.js';
import { SCREENING_QUEUE, redis } from '@payeeproof/api/src/queue.js';
import { audit } from '@payeeproof/api/src/services/audit.js';
import { registryRead, invoiceRead } from '@payeeproof/api/src/services/chain-read.js';
import { screen, statusFromFindings, type Finding } from '@payeeproof/api/src/services/fraud.js';
import { publish } from '@payeeproof/api/src/stream.js';
import { invoiceHashOf } from '@payeeproof/mldsa';
import { Worker } from 'bullmq';

export interface ScreeningJob {
  invoiceId: string;
}

const DEFAULT_POLICY = {
  maxAmountMinor: 100_000_000_000n, // 10,000 USDC
  allowedCurrencies: ['USDC'],
  cooldownSecs: 3600,
};

export const screeningWorker = new Worker<ScreeningJob>(
  SCREENING_QUEUE,
  async (job) => {
    const { invoiceId } = job.data;
    const inv = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      include: { extraction: true },
    });

    // 1 ── resolve the supplier: explicit id first, else the extracted name
    const supplier = inv.supplierId
      ? await prisma.supplier.findUnique({
          where: { supplierId: inv.supplierId },
          include: { policy: true },
        })
      : ((await matchSupplierByName(inv.extraction?.supplierNameRaw ?? null)) ??
        (await matchSupplierInText(inv.extraction?.rawText ?? null)));

    console.log(
      `[screen] ${inv.fileName} explicitId=${inv.supplierId ?? 'none'} ` +
        `nameRaw=${inv.extraction?.supplierNameRaw ?? 'null'} ` +
        `rawTextLen=${inv.extraction?.rawText?.length ?? 'none'} ` +
        `resolved=${supplier?.legalName ?? 'NONE'}`,
    );

    // 2 ── read LIVE chain state. The chain is authoritative: a supplier
    //      record that was valid when we cached it may have moved since.
    let liveDestination: string | null = null;
    let liveStatus: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | null = null;
    let liveLastChangeAt: Date | null = null;

    if (supplier && registryRead.available()) {
      try {
        const onChain = await registryRead.getSupplier(supplier.supplierId);
        if (onChain) {
          liveDestination = onChain.payoutDestination;
          liveStatus = onChain.status;
          liveLastChangeAt = onChain.lastChangeAt;

          if (
            onChain.payoutDestination !== supplier.payoutDestination ||
            onChain.status !== supplier.status
          ) {
            await prisma.supplier.update({
              where: { id: supplier.id },
              data: {
                payoutDestination: onChain.payoutDestination,
                status: onChain.status,
                nonce: onChain.nonce,
                lastChangeAt: onChain.lastChangeAt,
                onChain: true,
              },
            });
            await audit(inv.id, 'system', 'registry_reconciled', {
              was: supplier.payoutDestination,
              now: onChain.payoutDestination,
            });
          }
        }
      } catch (e) {
        job.log(`chain read failed, screening against cached state: ${(e as Error).message}`);
      }
    }

    const effectiveDestination = liveDestination ?? supplier?.payoutDestination ?? null;
    const effectiveStatus = liveStatus ?? supplier?.status ?? null;

    // 3 ── invoice hash, and the chain's own duplicate check
    let invoiceHash: string | null = null;
    let duplicateOnChain = false;
    if (
      supplier &&
      inv.amountMinor !== null &&
      inv.beneficiary &&
      inv.currency &&
      inv.invoiceNumber
    ) {
      invoiceHash = invoiceHashOf({
        supplierId: supplier.supplierId,
        invoiceNumber: inv.invoiceNumber,
        amountMinor: inv.amountMinor,
        currency: inv.currency,
        beneficiary: inv.beneficiary,
        dueDate: inv.dueDate ?? new Date(0),
      });
      duplicateOnChain = await invoiceRead.exists(invoiceHash);
    }

    const duplicateInDb = Boolean(
      await prisma.invoice.findFirst({
        where: { docSha256: inv.docSha256, id: { not: inv.id } },
      }),
    );

    // 4 ── screen
    const policy = supplier?.policy
      ? {
          maxAmountMinor: supplier.policy.maxAmountMinor,
          allowedCurrencies: supplier.policy.allowedCurrencies,
          cooldownSecs: supplier.policy.cooldownSecs,
        }
      : DEFAULT_POLICY;

    const llm = inv.extraction?.llmResponse as { ambiguousAddresses?: string[] } | null;

    const findings = screen({
      invoice: {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        amountMinor: inv.amountMinor,
        currency: inv.currency,
        beneficiary: inv.beneficiary,
        docSha256: inv.docSha256,
        ambiguousAddresses: llm?.ambiguousAddresses,
      },
      supplier:
        supplier && effectiveDestination && effectiveStatus
          ? {
              supplierId: supplier.supplierId,
              legalName: supplier.legalName,
              status: effectiveStatus,
              payoutDestination: effectiveDestination,
              lastChangeAt: liveLastChangeAt ?? supplier.lastChangeAt,
            }
          : null,
      policy,
      duplicateOnChain,
      duplicateInDb,
      now: new Date(),
    });

    // 5 ── persist
    await prisma.fraudFinding.deleteMany({ where: { invoiceDbId: inv.id } });
    if (findings.length) {
      await prisma.fraudFinding.createMany({
        data: findings.map((f) => ({ invoiceDbId: inv.id, ...f })),
      });
    }

    const status = statusFromFindings(findings);
    await prisma.invoice.update({
      where: { id: inv.id },
      data: {
        status,
        invoiceHash,
        supplierDbId: supplier?.id ?? null,
        supplierId: supplier?.supplierId ?? null,
      },
    });

    await audit(inv.id, 'system', 'invoice_screened', {
      findings: findings.length,
      status,
      checkedAgainst: registryRead.available() ? 'live-chain' : 'cached',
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
  },
  { connection: redis, concurrency: 2 },
);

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
 * Deterministic fallback: look for a registered supplier's legal name in the
 * document text. supplierNameRaw comes from the LLM, so without an API key it
 * is null — and the whole pipeline is designed to work without one. Matching
 * on the registry rather than on the document means we never invent a
 * supplier, and an ambiguous match still returns null.
 *
 * Note this deliberately matches on NAME, never on the payout address: a
 * tampered invoice must not be able to identify itself by the attacker's
 * address and thereby dodge BENEFICIARY_MISMATCH.
 */
async function matchSupplierInText(rawText: string | null) {
  if (!rawText) return null;
  const haystack = rawText.toLowerCase();
  const all = await prisma.supplier.findMany({ include: { policy: true } });
  const hits = all.filter((s) => haystack.includes(s.legalName.toLowerCase()));
  return hits.length === 1 ? hits[0]! : null;
}
