import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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

const SIG_BYTES = 3309;
const MSG_BYTES = 87;

/** Demo signing keys, one file per supplier. Git ignores *.seed, and they never go to Postgres. */
const KEY_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../demo-keys');
const seedFile = (supplierIdHex: string) => join(KEY_DIR, `${supplierIdHex}.seed`);
const savedSeed = (supplierIdHex: string) =>
  readFile(seedFile(supplierIdHex), 'utf8').catch(() => null);

const publicKeyOf = (seed: string) => Buffer.from(verifyingKeyOf(seed)).toString('base64url');

/** The supplier signs its own changes and this server doesn't have its key. */
export class SupplierKeyMissingError extends Error {}

/** Makes a signing key for a demo supplier and returns the public half. Keeps an existing one. */
export async function generateDemoKey(supplierIdHex: string): Promise<string> {
  const saved = await savedSeed(supplierIdHex);
  if (saved) return publicKeyOf(saved);
  const { seed } = newSupplierKeypair();
  await mkdir(KEY_DIR, { recursive: true });
  await writeFile(seedFile(supplierIdHex), seed, { mode: 0o600, flag: 'wx' });
  return publicKeyOf(seed);
}

/** The demo key that belongs to this supplier's registered public key. */
async function demoSeedFor(supplierIdHex: string, mldsaPublicKey: string | null): Promise<string> {
  for (const seed of [await savedSeed(supplierIdHex), env.DEMO_SUPPLIER_SEED]) {
    if (seed && publicKeyOf(seed) === mldsaPublicKey) return seed;
  }
  throw new SupplierKeyMissingError(
    "This server does not hold the supplier's signing key, so the supplier has to send the signature.",
  );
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
  supplierIdHex: string;
  mldsaPublicKey: string | null;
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

  const seed = await demoSeedFor(params.supplierIdHex, params.mldsaPublicKey);
  const signature = signDestChange(seed, message);
  if (signature.length !== SIG_BYTES) {
    throw new Error(`signature must be ${SIG_BYTES} bytes, got ${signature.length}`);
  }

  // Verify off-chain first. The host function panics rather than returning
  // false, so a bad signature on-chain costs a failed transaction and gives no
  // reason; this gives a readable error before we spend anything.
  if (!verifyDestChange(verifyingKeyOf(seed), message, signature)) {
    throw new Error('ML-DSA-65 self-verification failed: signer and context do not match');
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
