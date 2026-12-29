import { requireContract } from '@payeeproof/contract-clients';
import type { Verdict } from '@payeeproof/shared-types';
import { bytes32, simulateRead } from './chain-read.js';

const hex = (v: unknown) => Buffer.from(v as Uint8Array).toString('hex');

/** The contract's Verdict struct, as the API sends it. */
export function toVerdict(raw: unknown): Verdict {
  const v = raw as Record<string, unknown>;
  return {
    verdictId: hex(v.verdict_id),
    invoiceHash: hex(v.invoice_hash),
    supplierId: hex(v.supplier_id),
    policyHash: hex(v.policy_hash),
    intentHash: hex(v.intent_hash),
    registryHash: hex(v.registry_hash),
    contextHash: hex(v.context_hash),
    allowed: Boolean(v.allowed),
    reason: String(v.reason),
    expiry: String(v.expiry), // unix seconds
  };
}

/** Read from payment_policy, never from our database: the chain is what settlement checks. */
export async function readVerdict(verdictId: string): Promise<Verdict> {
  return toVerdict(
    await simulateRead(requireContract('payment_policy'), 'get_verdict', [bytes32(verdictId)]),
  );
}
