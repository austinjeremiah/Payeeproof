import { EXTERNAL, requireContract } from '@payeeproof/contract-clients';
import { Address, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { platformKeypair } from '../chain.js';
import { audit } from './audit.js';
import { ContractCallError, invoiceRead, simulateRead } from './chain-read.js';
import { submitWithPlatformKey } from './chain-write.js';
import { publish } from '../stream.js';

/**
 * Approval and payment against Backend A's payment_policy and settlement.
 *
 * approve() calls payment_policy.evaluate, which stores a Verdict binding the
 * exact registry state the decision was made against. pay() then calls
 * settlement.execute_payment, which re-reads the registry and refuses if
 * anything moved — the TOCTOU guard.
 */

const VERDICT_TTL_SECS = 3600n;

function bytes(hex: string) {
  return nativeToScVal(Buffer.from(hex, 'hex'), { type: 'bytes' });
}

function usdcSac(): string {
  return env.USDC_SAC_ID ?? EXTERNAL.usdc_sac;
}

export interface ApprovalResult {
  verdictId: string;
  allowed: boolean;
  reason: string;
  txHash: string;
  ledger: number;
}

/**
 * invoice_registry.submit_invoice — records the invoice on-chain.
 *
 * payment_policy.evaluate judges a RECORDED invoice, so this has to happen
 * first or evaluate returns Error(Contract, #9) InvoiceNotFound. Submitting is
 * also free duplicate detection: the registry rejects a hash it already holds,
 * and because §8.2 puts the beneficiary inside the hash, a tampered copy is a
 * different invoice rather than a clash.
 */
export async function submitInvoiceOnChain(invoiceDbId: string): Promise<string | null> {
  const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceDbId } });
  if (!inv.invoiceHash || !inv.supplierId || inv.amountMinor === null || !inv.beneficiary) {
    throw new ContractCallError('invoice is not fully extracted', null);
  }
  if (inv.submitTxHash) return inv.submitTxHash;

  // Already on-chain from an earlier run? Then there is nothing to submit.
  if (await invoiceRead.exists(inv.invoiceHash)) return null;

  const submitter = platformKeypair().publicKey();
  const dueDate = BigInt(Math.floor((inv.dueDate ?? new Date(0)).getTime() / 1000));

  const { txHash, ledger } = await submitWithPlatformKey(
    requireContract('invoice_registry'),
    'submit_invoice',
    [
      new Address(submitter).toScVal(),
      bytes(inv.invoiceHash),
      bytes(inv.supplierId),
      nativeToScVal(inv.amountMinor, { type: 'i128' }),
      nativeToScVal(inv.currency ?? 'USDC', { type: 'symbol' }),
      new Address(inv.beneficiary).toScVal(),
      nativeToScVal(dueDate, { type: 'u64' }),
      bytes(inv.docSha256),
    ],
  );

  await prisma.invoice.update({ where: { id: invoiceDbId }, data: { submitTxHash: txHash } });
  await audit(invoiceDbId, submitter, 'invoice_submitted_onchain', {
    invoiceHash: inv.invoiceHash,
  }, txHash, ledger);
  return txHash;
}

/** payment_policy.evaluate — stores a verdict and returns it. */
export async function approveInvoice(invoiceDbId: string): Promise<ApprovalResult> {
  // The policy judges a recorded invoice; make sure it is recorded.
  await submitInvoiceOnChain(invoiceDbId);

  const inv = await prisma.invoice.findUniqueOrThrow({
    where: { id: invoiceDbId },
    include: { supplier: true },
  });

  if (!inv.invoiceHash || !inv.supplierId || inv.amountMinor === null || !inv.beneficiary) {
    throw new ContractCallError(
      'invoice is not fully extracted — screen it before approving',
      null,
    );
  }

  const { txHash, ledger } = await submitWithPlatformKey(
    requireContract('payment_policy'),
    'evaluate',
    [
      bytes(inv.invoiceHash),
      bytes(inv.supplierId),
      new Address(inv.beneficiary).toScVal(),
      nativeToScVal(inv.amountMinor, { type: 'i128' }),
      nativeToScVal(inv.currency ?? 'USDC', { type: 'symbol' }),
      nativeToScVal(VERDICT_TTL_SECS, { type: 'u64' }),
    ],
  );

  // Read the verdict back so we store exactly what the chain stored.
  const verdict = await readVerdictForInvoice(inv.invoiceHash);

  await prisma.invoice.update({
    where: { id: invoiceDbId },
    data: {
      status: verdict.allowed ? 'APPROVED' : 'BLOCKED',
      verdictId: verdict.verdictId,
    },
  });

  await audit(invoiceDbId, 'platform', 'invoice_approved', verdict, txHash, ledger);
  if (verdict.allowed) {
    await publish('invoice.approved', { invoiceId: invoiceDbId, verdictId: verdict.verdictId });
  }

  return { ...verdict, txHash, ledger };
}

interface VerdictView {
  verdictId: string;
  allowed: boolean;
  reason: string;
}

/**
 * evaluate() both stores and returns the verdict, so the submitted
 * transaction's return value is the verdict itself; re-simulating the same
 * call reproduces it without another fee.
 */
async function readVerdictForInvoice(invoiceHashHex: string): Promise<VerdictView> {
  const inv = await prisma.invoice.findFirstOrThrow({
    where: { invoiceHash: invoiceHashHex },
  });
  const raw = await simulateRead<Record<string, unknown>>(
    requireContract('payment_policy'),
    'evaluate',
    [
      bytes(invoiceHashHex),
      bytes(inv.supplierId!),
      new Address(inv.beneficiary!).toScVal(),
      nativeToScVal(inv.amountMinor!, { type: 'i128' }),
      nativeToScVal(inv.currency ?? 'USDC', { type: 'symbol' }),
      nativeToScVal(VERDICT_TTL_SECS, { type: 'u64' }),
    ],
  );
  return {
    verdictId: Buffer.from(raw.verdict_id as Uint8Array).toString('hex'),
    allowed: Boolean(raw.allowed),
    reason: String(raw.reason),
  };
}

export interface PaymentResult {
  txHash: string;
  ledger: number;
  amountMinor: string;
}

/**
 * settlement.execute_payment. Refuses on a stale verdict, an expired verdict,
 * an already-settled invoice, or a beneficiary that is not the supplier's
 * current destination.
 */
export async function payInvoice(invoiceDbId: string): Promise<PaymentResult> {
  const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceDbId } });
  if (!inv.invoiceHash || !inv.verdictId) {
    throw new ContractCallError('invoice has no verdict — approve it first', null);
  }

  const payer = platformKeypair().publicKey();

  const { txHash, ledger } = await submitWithPlatformKey(
    requireContract('settlement'),
    'execute_payment',
    [
      new Address(payer).toScVal(),
      bytes(inv.invoiceHash),
      bytes(inv.verdictId),
      new Address(usdcSac()).toScVal(),
    ],
  );

  await prisma.invoice.update({
    where: { id: invoiceDbId },
    data: {
      status: 'SETTLED',
      settlementTxHash: txHash,
      settledAmount: inv.amountMinor,
    },
  });

  await audit(invoiceDbId, payer, 'invoice_settled', {
    amountMinor: inv.amountMinor?.toString() ?? null,
    token: usdcSac(),
  }, txHash, ledger);
  await publish('invoice.settled', {
    invoiceId: invoiceDbId,
    txHash,
    amountMinor: inv.amountMinor?.toString() ?? null,
  });

  return { txHash, ledger, amountMinor: inv.amountMinor?.toString() ?? '0' };
}

/**
 * Simulate a payment without submitting. This is how the UI shows "the chain
 * refuses it too": a failing simulation carrying Error(Contract, #12) is the
 * observable artefact of the block, since an Err return rolls back its own
 * events. Costs nothing and is instant.
 */
export async function simulatePayment(
  invoiceDbId: string,
): Promise<{ wouldSucceed: boolean; error?: string; contractErrorCode?: number | null }> {
  const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceDbId } });
  if (!inv.invoiceHash || !inv.verdictId) {
    return { wouldSucceed: false, error: 'no verdict — approve first', contractErrorCode: null };
  }
  const payer = platformKeypair().publicKey();
  try {
    await simulateRead<unknown>(requireContract('settlement'), 'execute_payment', [
      new Address(payer).toScVal(),
      bytes(inv.invoiceHash),
      bytes(inv.verdictId),
      new Address(usdcSac()).toScVal(),
    ]);
    return { wouldSucceed: true };
  } catch (e) {
    const err = e as ContractCallError;
    return {
      wouldSucceed: false,
      error: err.message,
      contractErrorCode: err.contractErrorCode ?? null,
    };
  }
}

export type { xdr };
