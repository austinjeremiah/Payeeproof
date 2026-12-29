import { UltraHonkBackend } from '@aztec/bb.js';
import { Noir } from '@noir-lang/noir_js';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * UltraHonk proofs for Backend A's `po_range` circuit.
 *
 * The circuit proves an invoice amount lies inside its purchase-order band
 * without revealing the amount, and binds the proof to one invoice hash so a
 * proof cannot be replayed against a different invoice.
 *
 *   private: amount, blinding
 *   public:  invoice_hi, invoice_lo, po_min, po_max
 *   returns: a Poseidon2 commitment over all four
 *
 * Versions are pinned exactly (bb.js 0.87.0, noir_js 1.0.0-beta.11) because
 * the deployed Soroban verifier is audited against that bb: a different one
 * produces proofs it rejects, with no useful error.
 */

const here = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(here, '../../..');

export const CIRCUIT_PATH = resolve(
  REPO_ROOT,
  'backend/contracts/circuits/artifacts/po_range.json',
);
export const VK_PATH = resolve(REPO_ROOT, 'backend/contracts/circuits/vks/po_range.vk.bin');

interface CompiledCircuit {
  bytecode: string;
  abi: unknown;
}

let cached: { noir: Noir; backend: UltraHonkBackend } | null = null;

async function init() {
  if (cached) return cached;
  const circuit = JSON.parse(await readFile(CIRCUIT_PATH, 'utf8')) as CompiledCircuit;
  const noir = new Noir(circuit as never);
  const backend = new UltraHonkBackend(circuit.bytecode);
  cached = { noir, backend };
  return cached;
}

/** A 256-bit hash does not fit one BN254 field, so the circuit takes halves. */
export function splitInvoiceHash(invoiceHashHex: string): { hi: string; lo: string } {
  const clean = invoiceHashHex.replace(/^0x/, '').padStart(64, '0');
  if (clean.length !== 64) throw new Error(`invoice hash must be 32 bytes, got ${clean}`);
  return { hi: `0x${clean.slice(0, 32)}`, lo: `0x${clean.slice(32)}` };
}

export interface ProveInput {
  /** Invoice total in integer minor units (7 decimals). Stays private. */
  amountMinor: bigint;
  /** Random blinding factor, so the commitment does not leak the amount. */
  blinding: bigint;
  invoiceHashHex: string;
  poMinMinor: bigint;
  poMaxMinor: bigint;
}

export interface ProofBundle {
  proofHex: string;
  publicInputs: string[];
  /** Poseidon2 commitment the circuit returns. */
  commitment: string;
  ms: number;
  proofBytes: number;
}

export async function provePoRange(input: ProveInput): Promise<ProofBundle> {
  if (input.amountMinor < input.poMinMinor || input.amountMinor > input.poMaxMinor) {
    // Fail here rather than inside the prover: the circuit's assert produces
    // an opaque error, and this is a perfectly ordinary business condition.
    throw new Error(
      `amount ${input.amountMinor} is outside the purchase order band ` +
        `[${input.poMinMinor}, ${input.poMaxMinor}]`,
    );
  }

  const { noir, backend } = await init();
  const { hi, lo } = splitInvoiceHash(input.invoiceHashHex);
  const started = performance.now();

  const { witness, returnValue } = await noir.execute({
    amount: input.amountMinor.toString(),
    blinding: input.blinding.toString(),
    invoice_hi: hi,
    invoice_lo: lo,
    po_min: input.poMinMinor.toString(),
    po_max: input.poMaxMinor.toString(),
  });

  // keccak transcript, non-ZK UltraHonk — must match the flavour the Soroban
  // verifier was built for, or a correct proof still fails on-chain.
  const { proof, publicInputs } = await backend.generateProof(witness, { keccak: true });

  return {
    proofHex: Buffer.from(proof).toString('hex'),
    publicInputs,
    commitment: String(returnValue),
    ms: Math.round(performance.now() - started),
    proofBytes: proof.length,
  };
}

/** Local verification, before spending a transaction asking the chain. */
export async function verifyLocally(bundle: ProofBundle): Promise<boolean> {
  const { backend } = await init();
  return backend.verifyProof(
    {
      proof: Uint8Array.from(Buffer.from(bundle.proofHex, 'hex')),
      publicInputs: bundle.publicInputs,
    },
    { keccak: true },
  );
}

export async function destroy() {
  if (cached) {
    await cached.backend.destroy();
    cached = null;
  }
}
