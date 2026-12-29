import { isDeployed, requireContract } from '@payeeproof/contract-clients';
import { provePoRange, verifyLocally, type ProofBundle } from '@payeeproof/prover';
import { nativeToScVal } from '@stellar/stellar-sdk';
import { ContractCallError, simulateRead } from './chain-read.js';
import { submitWithPlatformKey } from './chain-write.js';

/**
 * Zero-knowledge range proofs: an invoice amount is inside its purchase-order
 * band, proved without revealing the amount, and bound to one invoice hash.
 *
 * Proof generation lives in @payeeproof/prover (bb.js pinned to the exact
 * version the deployed verifier was audited against); this file is the chain
 * side.
 */

export interface ProofResult extends ProofBundle {
  verifiedLocally: boolean;
}

export async function proveInvoiceInRange(params: {
  amountMinor: bigint;
  invoiceHashHex: string;
  poMinMinor: bigint;
  poMaxMinor: bigint;
  blinding?: bigint;
}): Promise<ProofResult> {
  const bundle = await provePoRange({
    amountMinor: params.amountMinor,
    blinding: params.blinding ?? randomBlinding(),
    invoiceHashHex: params.invoiceHashHex,
    poMinMinor: params.poMinMinor,
    poMaxMinor: params.poMaxMinor,
  });
  return { ...bundle, verifiedLocally: await verifyLocally(bundle) };
}

/**
 * The contract takes the public inputs as one concatenated byte string, each
 * field element padded to 32 bytes.
 */
export function packPublicInputs(publicInputs: string[]): Buffer {
  return Buffer.concat(
    publicInputs.map((p) => {
      const hex = p.replace(/^0x/, '').padStart(64, '0');
      if (hex.length !== 64) throw new Error(`public input is not 32 bytes: ${p}`);
      return Buffer.from(hex, 'hex');
    }),
  );
}

export function proofsAvailable(): boolean {
  return isDeployed('po_range_verifier');
}

/**
 * Ask the deployed verifier, without spending a transaction. The contract
 * returns unit on success and Error(Contract, #19) ProofInvalid otherwise, so
 * a successful simulation IS the verification.
 */
export async function verifyOnChain(
  bundle: ProofBundle,
): Promise<{ verified: boolean; error?: string; contractErrorCode?: number | null }> {
  try {
    await simulateRead<unknown>(requireContract('po_range_verifier'), 'verify_proof', [
      nativeToScVal(Buffer.from(bundle.proofHex, 'hex'), { type: 'bytes' }),
      nativeToScVal(packPublicInputs(bundle.publicInputs), { type: 'bytes' }),
    ]);
    return { verified: true };
  } catch (e) {
    const err = e as ContractCallError;
    return {
      verified: false,
      error: err.message,
      contractErrorCode: err.contractErrorCode ?? null,
    };
  }
}

/** Submit a verification for the record, when a tx hash is wanted. */
export async function verifyOnChainSubmitted(bundle: ProofBundle) {
  return submitWithPlatformKey(requireContract('po_range_verifier'), 'verify_proof', [
    nativeToScVal(Buffer.from(bundle.proofHex, 'hex'), { type: 'bytes' }),
    nativeToScVal(packPublicInputs(bundle.publicInputs), { type: 'bytes' }),
  ]);
}

function randomBlinding(): bigint {
  // A blinding factor must be unpredictable, or the commitment leaks the
  // amount to anyone who can guess it.
  const bytes = crypto.getRandomValues(new Uint8Array(31));
  return BigInt('0x' + Buffer.from(bytes).toString('hex'));
}
