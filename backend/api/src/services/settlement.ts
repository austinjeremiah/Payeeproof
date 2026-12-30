import { EXTERNAL, requireContract } from '@payeeproof/contract-clients';
import type { FindingCode } from '@payeeproof/shared-types';
import type { Invoice } from '@prisma/client';
import { Address, Asset, nativeToScVal } from '@stellar/stellar-sdk';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { NETWORK_PASSPHRASE, buyerKeypair, platformKeypair } from '../chain.js';
import { audit } from './audit.js';
import { ChainTimeoutError, ContractCallError, bytes32 as bytes, invoiceRead, simulateRead } from './chain-read.js';
import { inTurn, submitWithBuyerKey, submitWithPlatformKey } from './chain-write.js';
import { paidCopyOf } from './duplicates.js';
import { rescreenOpenInvoices } from './suppliers.js';
import { toVerdict } from './verdict.js';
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
  if (await invoiceRead.exists(inv.invoiceHash)) return inv.submitTxHash;

  const submitter = platformKeypair().publicKey();
  const dueDate = BigInt(Math.floor((inv.dueDate ?? new Date(0)).getTime() / 1000));

  const submit = submitWithPlatformKey(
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
  const { txHash, ledger } = await submit.catch(async (e) => {
    // It may still be recorded. Keep the hash, so it isn't taken for a duplicate later.
    if (e instanceof ChainTimeoutError) {
      await prisma.invoice.update({ where: { id: invoiceDbId }, data: { submitTxHash: e.txHash } });
    }
    throw e;
  });

  await prisma.invoice.update({ where: { id: invoiceDbId }, data: { submitTxHash: txHash } });
  await audit(invoiceDbId, submitter, 'invoice_submitted_onchain', {
    invoiceHash: inv.invoiceHash,
  }, txHash, ledger);
  return txHash;
}

/** The finding that explains each refusal of payment_policy. */
const FINDING_FOR: Record<string, FindingCode> = {
  SUPPLIER_SUSPENDED: 'SUPPLIER_SUSPENDED',
  BENEFICIARY_MISMATCH: 'BENEFICIARY_MISMATCH',
  AMOUNT_OVER_POLICY: 'AMOUNT_OVER_POLICY',
  CURRENCY_NOT_ALLOWED: 'CURRENCY_MISMATCH',
  COOLDOWN_ACTIVE: 'DESTINATION_RECENTLY_CHANGED',
};

/** payment_policy.evaluate, signed by the buyer. Stores a verdict and returns it. */
export async function approveInvoice(invoiceDbId: string): Promise<ApprovalResult> {
  await refuseIfPaid(await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceDbId } }));

  // The policy judges a recorded invoice; make sure it is recorded.
  await submitInvoiceOnChain(invoiceDbId);

  const inv = await prisma.invoice.findUniqueOrThrow({
    where: { id: invoiceDbId },
    include: { supplier: true },
  });

  if (!inv.invoiceHash || !inv.supplierId || inv.amountMinor === null || !inv.beneficiary) {
    throw new ContractCallError(
      'invoice is not fully extracted. Screen it before approving.',
      null,
    );
  }

  const { txHash, ledger, returned } = await submitWithBuyerKey(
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

  const { verdictId, allowed, reason } = toVerdict(returned);
  const verdict = { verdictId, allowed, reason };

  await prisma.invoice.update({
    where: { id: invoiceDbId },
    data: {
      status: verdict.allowed ? 'APPROVED' : 'BLOCKED',
      verdictId: verdict.verdictId,
    },
  });

  const buyer = buyerKeypair().publicKey();
  if (allowed) {
    await audit(invoiceDbId, buyer, 'invoice_approved', verdict, txHash, ledger);
    await publish('invoice.approved', { invoiceId: invoiceDbId, verdictId });
  } else {
    const code = FINDING_FOR[reason];
    if (code) {
      await prisma.fraudFinding.create({
        data: {
          invoiceDbId,
          code,
          severity: 'BLOCK',
          expected: 'allowed by the on-chain payment policy',
          observed: reason,
          detail: 'The payment policy contract refused this invoice when it was sent for approval.',
        },
      });
    }
    await audit(invoiceDbId, buyer, 'payment_blocked', verdict, txHash, ledger);
    await publish('invoice.blocked', { invoiceId: invoiceDbId, code: code ?? reason });
  }

  return { ...verdict, txHash, ledger };
}

export interface PaymentResult {
  txHash: string;
  ledger: number | null;
  amountMinor: string;
}

/**
 * The contract address of the token an invoice is denominated in.
 *
 * The settlement contract keeps its own currency-to-token table and refuses
 * a token that is not in it, so this has to agree with what was registered
 * there. USDC comes from configuration because it was deployed before this
 * project existed; everything else is a Stellar asset contract, whose
 * address is derived from the asset and so cannot drift.
 */
function tokenFor(currency: string | null): string {
  const code = (currency ?? 'USDC').toUpperCase();
  if (code === 'USDC') return usdcSac();
  return new Asset(code, platformKeypair().publicKey()).contractId(NETWORK_PASSPHRASE);
}

function paymentArgs(inv: {
  invoiceHash: string | null;
  verdictId: string | null;
  currency: string | null;
}) {
  if (!inv.invoiceHash || !inv.verdictId) {
    throw new ContractCallError('invoice has no verdict. Approve it first.', null);
  }
  return [
    new Address(buyerKeypair().publicKey()).toScVal(),
    bytes(inv.invoiceHash),
    bytes(inv.verdictId),
    new Address(tokenFor(inv.currency)).toScVal(),
  ];
}

/** Uses the contracts' own code for an invoice that was already paid. */
async function refuseIfPaid(inv: Invoice) {
  if (inv.status === 'SETTLED') {
    throw new ContractCallError('This invoice has already been paid.', 11);
  }
  if (await paidCopyOf(inv)) {
    throw new ContractCallError(
      `Another copy of invoice ${inv.invoiceNumber} was already paid. Paying this one would pay it twice.`,
      11,
    );
  }
}

/** Copies of one invoice are paid one after the other, so the second sees the first. */
export async function payInvoice(invoiceDbId: string): Promise<PaymentResult> {
  const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceDbId } });
  return inTurn(`${inv.supplierId}:${inv.invoiceNumber?.trim().toLowerCase()}`, () => pay(invoiceDbId));
}

/**
 * settlement.execute_payment, signed by the buyer, whose USDC it moves.
 * Refuses on a stale verdict, an expired verdict, an already-settled invoice,
 * or a beneficiary that is not the supplier's current destination.
 */
async function pay(invoiceDbId: string): Promise<PaymentResult> {
  const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceDbId } });
  await refuseIfPaid(inv);
  const args = paymentArgs(inv);

  let txHash: string;
  let ledger: number | null = null;
  try {
    ({ txHash, ledger } = await submitWithBuyerKey(requireContract('settlement'), 'execute_payment', args));
  } catch (e) {
    // No answer in time says nothing about the money. The contract knows.
    if (e instanceof ChainTimeoutError) {
      if (!(await invoiceRead.settled(inv.invoiceHash!))) throw e;
      txHash = e.txHash;
    } else {
      await prisma.invoice.update({ where: { id: invoiceDbId }, data: { status: 'SETTLEMENT_FAILED' } });
      throw e;
    }
  }

  await prisma.invoice.update({
    where: { id: invoiceDbId },
    data: {
      status: 'SETTLED',
      settlementTxHash: txHash,
      settledAmount: inv.amountMinor,
    },
  });

  const amountMinor = inv.amountMinor?.toString() ?? '0';
  await audit(invoiceDbId, buyerKeypair().publicKey(), 'invoice_settled', {
    amountMinor,
    currency: inv.currency ?? 'USDC',
    token: tokenFor(inv.currency),
  }, txHash, ledger);
  await publish('invoice.settled', {
    invoiceId: invoiceDbId,
    txHash,
    amountMinor,
    currency: inv.currency ?? 'USDC',
  });
  // Its other copies are duplicates from now on. The money has moved, so a failure here is not an error.
  if (inv.supplierId && inv.invoiceNumber) {
    await rescreenOpenInvoices(inv.supplierId, inv.invoiceNumber).catch(() => {});
  }

  return { txHash, ledger, amountMinor };
}

/**
 * Simulate a payment without submitting. This is how the UI shows "the chain
 * refuses it too": a failing simulation carrying Error(Contract, #12) is the
 * observable artefact of the block, since an Err return rolls back its own
 * events. Costs nothing and is instant. Throws what the payment would throw.
 */
export async function simulatePayment(invoiceDbId: string): Promise<void> {
  const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceDbId } });
  await simulateRead<unknown>(requireContract('settlement'), 'execute_payment', paymentArgs(inv));
}
