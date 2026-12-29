import { createHash } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import { prisma } from '../db.js';
import { platformKeypair } from '../chain.js';
import { audit } from './audit.js';
import { registryRead } from './chain-read.js';
import { addressChangedAt } from './suppliers.js';

/**
 * What an autonomous procurement agent actually buys: a signed statement that
 * a supplier is registered, where it is paid, and whether that moved recently.
 *
 * That last field is the valuable one. An agent about to pay an invoice wants
 * to know the payout address did not change this morning, and nothing on the
 * invoice itself can tell it that.
 */
export interface SupplierAttestation {
  supplierId: string;
  registered: boolean;
  status: string | null;
  payoutDestination: string | null;
  destinationLastChangedAt: string | null;
  postQuantumKeyBound: boolean;
  source: 'chain' | 'database';
  observedAt: string;
  network: string;
}

export interface SignedAttestation {
  attestation: SupplierAttestation;
  signature: {
    algorithm: 'ed25519';
    signer: string;
    /** base64 signature over sha256(canonical JSON of `attestation`). */
    value: string;
    payloadSha256: string;
  };
}

/** Deterministic JSON so the digest an agent recomputes matches ours. */
function canonical(o: Record<string, unknown>): string {
  return JSON.stringify(o, Object.keys(o).sort());
}

export async function buildAttestation(supplierIdHex: string): Promise<SupplierAttestation> {
  const onChain = registryRead.available()
    ? await registryRead.getSupplier(supplierIdHex).catch(() => null)
    : null;
  const row = await prisma.supplier.findUnique({ where: { supplierId: supplierIdHex } });

  if (onChain) {
    return {
      supplierId: supplierIdHex,
      registered: true,
      status: onChain.status,
      payoutDestination: onChain.payoutDestination,
      destinationLastChangedAt: addressChangedAt(onChain, row)?.toISOString() ?? null,
      postQuantumKeyBound: onChain.mldsaPublicKey !== null,
      source: 'chain',
      observedAt: new Date().toISOString(),
      network: 'stellar:testnet',
    };
  }

  return {
    supplierId: supplierIdHex,
    registered: Boolean(row),
    status: row?.status ?? null,
    payoutDestination: row?.payoutDestination ?? null,
    destinationLastChangedAt: row?.lastChangeAt?.toISOString() ?? null,
    postQuantumKeyBound: Boolean(row?.mldsaPublicKey),
    source: 'database',
    observedAt: new Date().toISOString(),
    network: 'stellar:testnet',
  };
}

/**
 * Sign the attestation with the platform key so the buyer can prove where it
 * came from. Ed25519, not ML-DSA: this is the platform vouching for a reading,
 * not a supplier authorising a payout. ML-DSA guards the payout address; this
 * guards the provenance of a quote.
 */
export async function signAttestation(
  attestation: SupplierAttestation,
): Promise<SignedAttestation> {
  const payload = canonical(attestation as unknown as Record<string, unknown>);
  const digest = createHash('sha256').update(payload).digest();

  let kp: Keypair;
  try {
    kp = platformKeypair();
  } catch {
    // No platform key configured: return the reading unsigned rather than
    // failing, and say so plainly in the signer field.
    return {
      attestation,
      signature: {
        algorithm: 'ed25519',
        signer: 'unsigned-no-platform-key',
        value: '',
        payloadSha256: digest.toString('hex'),
      },
    };
  }

  return {
    attestation,
    signature: {
      algorithm: 'ed25519',
      signer: kp.publicKey(),
      // Keypair.sign returns a Uint8Array, whose toString() takes no encoding.
      value: Buffer.from(kp.sign(digest)).toString('base64'),
      payloadSha256: digest.toString('hex'),
    },
  };
}

/** Record what an agent paid us, for the dashboard and the audit trail. */
export async function recordAgentPayment(params: {
  protocol: string;
  resource: string;
  payer: string;
  amountMinor: bigint;
  txHash?: string | null;
  receipt?: unknown;
  supplierId: string;
}) {
  await prisma.agentPayment.create({
    data: {
      protocol: params.protocol,
      resource: params.resource,
      payer: params.payer,
      amountMinor: params.amountMinor,
      txHash: params.txHash ?? null,
      receipt: (params.receipt ?? undefined) as never,
    },
  });
  await audit(null, params.payer, 'agent_payment', {
    protocol: params.protocol,
    payer: params.payer,
    amountMinor: params.amountMinor.toString(),
    supplierId: params.supplierId,
  }, params.txHash);
}
