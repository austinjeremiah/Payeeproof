import { createHash } from 'node:crypto';
import { requireContract } from '@payeeproof/contract-clients';
import { Address, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import type { Prisma, Supplier } from '@prisma/client';
import { buyerKeypair, platformKeypair } from '../chain.js';
import { prisma } from '../db.js';
import { screeningQueue } from '../queue.js';
import { audit } from './audit.js';
import { ContractCallError, bytes32, registryRead, simulateRead } from './chain-read.js';
import { submitWithBuyerKey, submitWithPlatformKey } from './chain-write.js';

/** What every new supplier starts with. */
export const DEFAULT_POLICY = {
  maxAmountMinor: 100_000_000_000n, // 10,000 USDC
  /**
   * What a supplier may invoice in. EURC is here because a European supplier
   * billing in euros is the ordinary case, not an exception: the policy
   * decides which currencies are acceptable, and the treasury's job is to
   * find them, not to refuse an invoice for being denominated sensibly.
   */
  allowedCurrencies: ['USDC', 'EURC'],
  /** After a payout address change, the app asks for a typed confirmation this long. */
  cooldownSecs: 3600,
};

/** The contract could refuse such payments outright. The demo changes an address and pays minutes later. */
const ON_CHAIN_COOLDOWN_SECS = 0n;

const registry = () => requireContract('supplier_registry');

export const metadataHash = (legalName: string, taxId: string) =>
  createHash('sha256').update(JSON.stringify({ legalName, taxId })).digest('hex');

/**
 * When the payout address last moved. The registry has one timestamp for that and
 * for lifting a suspension, but its nonce goes up only when a new address is accepted.
 */
export function addressChangedAt(
  chain: { nonce: bigint; lastChangeAt: Date | null },
  row: Pick<Supplier, 'nonce' | 'lastChangeAt'> | null,
): Date | null {
  if (chain.nonce === 0n) return null;
  return row?.nonce === chain.nonce && row.lastChangeAt ? row.lastChangeAt : chain.lastChangeAt;
}

/**
 * Bring our copy of a supplier in line with the registry, which decides.
 * Throws when the chain can't be read.
 */
export async function syncSupplier(row: Supplier): Promise<Supplier> {
  if (!registryRead.available()) return row;
  const chain = await registryRead.getSupplier(row.supplierId);
  const now = chain
    ? {
        payoutDestination: chain.payoutDestination,
        mldsaPublicKey: chain.mldsaPublicKey,
        status: chain.status,
        nonce: chain.nonce,
        lastChangeAt: addressChangedAt(chain, row),
        onChain: true,
      }
    : { status: 'PENDING' as const, onChain: false };

  const changed = Object.entries(now).some(([key, value]) => {
    const old = row[key as keyof Supplier];
    return value instanceof Date ? value.getTime() !== (old as Date | null)?.getTime() : value !== old;
  });
  if (!changed) return row;

  if (chain && row.onChain && chain.payoutDestination !== row.payoutDestination) {
    await audit(null, 'system', 'registry_reconciled', {
      supplierId: row.supplierId,
      was: row.payoutDestination,
      now: chain.payoutDestination,
    });
  }
  return prisma.supplier.update({ where: { id: row.id }, data: now });
}

const lastSync = new Map<string, number>();

/** For pages: at most one read every 5 seconds, and the last known state if the chain can't be read. */
export async function syncOrCached(row: Supplier): Promise<Supplier> {
  if (Date.now() - (lastSync.get(row.supplierId) ?? 0) < 5000) return row;
  lastSync.set(row.supplierId, Date.now());
  return syncSupplier(row).catch(() => row);
}

/** Register a supplier and its payment policy on-chain. Does only what is missing. */
export async function registerOnChain(row: Supplier): Promise<{ supplier: Supplier; txHash: string | null }> {
  if (!row.mldsaPublicKey) throw new Error('a supplier needs an ML-DSA-65 key to be registered');
  if (!registryRead.available()) {
    return { supplier: await prisma.supplier.update({ where: { id: row.id }, data: { status: 'ACTIVE' } }), txHash: null };
  }

  const admin = platformKeypair().publicKey();
  const adminArg = new Address(admin).toScVal();
  const id = bytes32(row.supplierId);
  let txHash: string | null = null;

  if (!(await registryRead.getSupplier(row.supplierId))) {
    const sent = await submitWithPlatformKey(registry(), 'register_supplier', [
      adminArg,
      id,
      nativeToScVal(Buffer.from(row.mldsaPublicKey, 'base64url'), { type: 'bytes' }),
      new Address(row.payoutDestination).toScVal(),
      bytes32(row.metadataHash),
    ]);
    txHash = sent.txHash;
    await prisma.supplier.update({ where: { id: row.id }, data: { registerTxHash: txHash } });
    await audit(null, admin, 'supplier_registered', { supplierId: row.supplierId }, txHash, sent.ledger);
  }

  // Without a policy, every approval for this supplier would fail.
  if (!(await hasPolicy(row.supplierId))) {
    await submitWithPlatformKey(requireContract('payment_policy'), 'set_policy', [
      adminArg,
      id,
      nativeToScVal(DEFAULT_POLICY.maxAmountMinor, { type: 'i128' }),
      xdr.ScVal.scvVec(DEFAULT_POLICY.allowedCurrencies.map((c) => nativeToScVal(c, { type: 'symbol' }))),
      nativeToScVal(ON_CHAIN_COOLDOWN_SECS, { type: 'u64' }),
    ]);
  }
  await prisma.policy.upsert({
    where: { supplierDbId: row.id },
    update: {},
    create: { supplierDbId: row.id, ...DEFAULT_POLICY },
  });

  return { supplier: await syncSupplier(row), txHash };
}

async function hasPolicy(supplierId: string): Promise<boolean> {
  try {
    await simulateRead(requireContract('payment_policy'), 'policy_hash', [bytes32(supplierId)]);
    return true;
  } catch (e) {
    if (e instanceof ContractCallError && e.contractErrorCode === 22) return false;
    throw e;
  }
}

/** Freeze or unfreeze payments to a supplier in the registry. */
export async function setSuspended(row: Supplier, suspended: boolean) {
  const admin = platformKeypair().publicKey();
  const { txHash, ledger } = await submitWithPlatformKey(
    registry(),
    suspended ? 'suspend_supplier' : 'reactivate_supplier',
    [new Address(admin).toScVal(), bytes32(row.supplierId)],
  );
  await audit(null, admin, suspended ? 'supplier_suspended' : 'supplier_reactivated',
    { supplierId: row.supplierId }, txHash, ledger);
  await rescreenOpenInvoices(row.supplierId);
  return { supplier: await syncSupplier(row), txHash };
}

/** The buyer confirms the address its supplier signed for. Only now does the payout address move. */
export async function approveChange(row: Supplier) {
  const buyer = buyerKeypair().publicKey();
  const pending = await registryRead.getPendingChange(row.supplierId);
  const { txHash, ledger, returned } = await submitWithBuyerKey(registry(), 'approve_destination_change', [
    new Address(buyer).toScVal(),
    bytes32(row.supplierId),
  ]);
  const newDestination = String(returned);
  const nonce = pending?.nonce;

  await audit(null, buyer, 'destination_change_approved', {
    supplierId: row.supplierId,
    oldDestination: row.payoutDestination,
    newDestination,
    nonce: nonce?.toString() ?? null,
  }, txHash, ledger);
  await prisma.destinationChange.updateMany({
    where: { supplierDbId: row.id, nonce, approvedAt: null },
    data: { approveTxHash: txHash, approvedAt: new Date() },
  });
  await syncSupplier({ ...row, payoutDestination: newDestination });
  await rescreenOpenInvoices(row.supplierId);
  return { destination: newDestination, txHash };
}

/** Something changed, so what screening said about these unpaid invoices may be wrong now. */
export async function rescreenOpenInvoices(supplierId: string, invoiceNumber?: string) {
  const status: Prisma.EnumInvoiceStatusFilter = {
    in: ['VERIFIED', 'BLOCKED', 'APPROVED', 'SETTLEMENT_FAILED'],
  };
  const open = await prisma.invoice.findMany({ where: { supplierId, invoiceNumber, status }, select: { id: true } });
  await screeningQueue.addBulk(open.map(({ id }) => ({ name: 'screen', data: { invoiceId: id } })));
}
