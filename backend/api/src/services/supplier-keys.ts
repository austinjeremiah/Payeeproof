import { requireContract } from '@payeeproof/contract-clients';
import {
  destChangeMessage,
  newSupplierKeypair,
  signDestChange,
  verifyDestChange,
  verifyingKeyOf,
} from '@payeeproof/mldsa';
import { nativeToScVal, Address } from '@stellar/stellar-sdk';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { registryRead, simulateRead } from './chain-read.js';
import { submitWithPlatformKey } from './chain-write.js';

/**
 * ML-DSA-65 signing for supplier payout-address changes.
 *
 * The message format and the signer both come from backend/packages/mldsa (Backend A).
 * Nothing here reimplements them: two implementations of the same 87 bytes
 * would drift, and the failure mode is an opaque host panic on-chain.
 *
 * Key custody: a real supplier holds its own seed. For the demo we hold one
 * seed for Northwind so the flow is watchable. That is a demo affordance, not
 * a design claim, and it is stated as such in the README and the UI.
 */

const PK_BYTES = 1952;
const SIG_BYTES = 3309;
const MSG_BYTES = 87;

/** Process-local. Seeds never go to Postgres — only a reference does. */
const demoSeeds = new Map<string, string>();

export async function generateDemoKey(supplierDbId: string) {
  const { seed, verifyingKey } = newSupplierKeypair();
  if (verifyingKey.length !== PK_BYTES) {
    throw new Error(`bad ML-DSA-65 verifying key length: ${verifyingKey.length}`);
  }
  demoSeeds.set(supplierDbId, seed);
  await prisma.supplier.update({
    where: { id: supplierDbId },
    data: {
      mldsaPublicKey: Buffer.from(verifyingKey).toString('base64url'),
      mldsaSeedRef: `demo:${supplierDbId}`,
    },
  });
  return { verifyingKey };
}

export function demoSeedFor(supplierDbId: string): string {
  const seed = demoSeeds.get(supplierDbId) ?? env.DEMO_SUPPLIER_SEED;
  if (!seed) {
    throw new Error('no demo seed available — set DEMO_SUPPLIER_SEED or call /keys');
  }
  return seed;
}

/** The public key for the demo seed, so we can check it matches the registry. */
export function demoVerifyingKey(supplierDbId: string): Uint8Array {
  return verifyingKeyOf(demoSeedFor(supplierDbId));
}

/**
 * The contract requires nonce == stored_nonce + 1 exactly, so the nonce is
 * ALWAYS read from the chain immediately before signing. Postgres can lag; the
 * chain cannot. Signing against a stale nonce yields Error(Contract, #7),
 * which looks like a signature bug when it is not.
 */
export async function nextNonce(supplierIdHex: string): Promise<bigint> {
  if (!registryRead.available()) {
    const row = await prisma.supplier.findUnique({ where: { supplierId: supplierIdHex } });
    return (row?.nonce ?? 0n) + 1n;
  }
  const onChain = await simulateRead<bigint | number | string>(
    requireContract('supplier_registry'),
    'get_nonce',
    [nativeToScVal(Buffer.from(supplierIdHex, 'hex'), { type: 'bytes' })],
  );
  return BigInt(String(onChain)) + 1n;
}

export interface SignedDestChange {
  message: Uint8Array;
  signature: Uint8Array;
  nonce: bigint;
}

/**
 * Sign a destination change as the supplier would.
 *
 * The two length assertions are not paranoia: they are the cheapest early
 * warning for "Backend A changed the message format" and "the wasm signer
 * returned something unexpected". A 3,308-byte signature fails on-chain with
 * an opaque host panic; failing here says why.
 */
export async function signDestinationChange(params: {
  supplierDbId: string;
  supplierIdHex: string;
  newDestination: string;
  nonce: bigint;
}): Promise<SignedDestChange> {
  const message = destChangeMessage({
    supplierId: Buffer.from(params.supplierIdHex, 'hex'),
    newDestination: params.newDestination,
    nonce: params.nonce,
  });
  if (message.length !== MSG_BYTES) {
    throw new Error(`message must be ${MSG_BYTES} bytes, got ${message.length}`);
  }

  const seed = demoSeedFor(params.supplierDbId);
  const signature = signDestChange(seed, message);
  if (signature.length !== SIG_BYTES) {
    throw new Error(`signature must be ${SIG_BYTES} bytes, got ${signature.length}`);
  }

  // Verify off-chain first. The host function panics rather than returning
  // false, so a bad signature on-chain costs a failed transaction and gives no
  // reason; this gives a readable error before we spend anything.
  if (!verifyDestChange(verifyingKeyOf(seed), message, signature)) {
    throw new Error('ML-DSA-65 self-verification failed — signer/context mismatch');
  }

  return { message, signature, nonce: params.nonce };
}

/** Submit request_destination_change. The ML-DSA signature is the authorization. */
export async function submitDestinationChange(params: {
  supplierIdHex: string;
  newDestination: string;
  nonce: bigint;
  signature: Uint8Array;
}) {
  return submitWithPlatformKey(
    requireContract('supplier_registry'),
    'request_destination_change',
    [
      nativeToScVal(Buffer.from(params.supplierIdHex, 'hex'), { type: 'bytes' }),
      new Address(params.newDestination).toScVal(),
      nativeToScVal(params.nonce, { type: 'u64' }),
      nativeToScVal(Buffer.from(params.signature), { type: 'bytes' }),
    ],
  );
}
