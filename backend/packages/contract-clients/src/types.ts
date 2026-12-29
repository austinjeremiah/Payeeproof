// Hand-written TS mirror of contracts/common/src/types.rs (00-CONTRACT.md §9).
// Backend A: once `pnpm bindings` generates real types from the deployed
// contracts, these can be deleted in favour of the generated ones.

export type SupplierStatus = 'Pending' | 'Active' | 'Suspended';

export interface Supplier {
  supplierId: string; // hex, 64 chars
  mldsaPublicKey: string; // base64url, 1952 bytes decoded
  payoutDestination: string; // G... or C...
  metadataHash: string; // hex
  status: SupplierStatus;
  nonce: bigint;
  lastChangeAt: bigint;
}

export interface PendingChange {
  newDestination: string;
  nonce: bigint;
  requestedAt: bigint;
}

export interface InvoiceRecord {
  invoiceHash: string;
  supplierId: string;
  amountMinor: bigint;
  currency: string;
  beneficiary: string;
  dueDate: bigint;
  docSha256: string;
  settled: boolean;
  settledTx: string | null;
}

export interface Verdict {
  verdictId: string;
  invoiceHash: string;
  supplierId: string;
  policyHash: string;
  intentHash: string;
  registryHash: string;
  contextHash: string;
  allowed: boolean;
  reason: string;
  expiry: bigint;
}

export const CONTRACT_ERRORS: Record<number, string> = {
  1: 'NOT_INITIALIZED',
  2: 'ALREADY_INITIALIZED',
  3: 'UNAUTHORIZED',
  4: 'SUPPLIER_NOT_FOUND',
  5: 'SUPPLIER_EXISTS',
  6: 'SUPPLIER_SUSPENDED',
  7: 'INVALID_NONCE',
  8: 'NO_PENDING_CHANGE',
  9: 'INVOICE_NOT_FOUND',
  10: 'INVOICE_EXISTS',
  11: 'INVOICE_ALREADY_SETTLED',
  12: 'BENEFICIARY_MISMATCH',
  13: 'AMOUNT_OVER_POLICY',
  14: 'CURRENCY_NOT_ALLOWED',
  15: 'VERDICT_EXPIRED',
  16: 'VERDICT_STALE',
  17: 'VERDICT_NOT_FOUND',
  18: 'COOLDOWN_ACTIVE',
  19: 'PROOF_INVALID',
  20: 'ORACLE_STALE',
  21: 'DESTINATION_COMMIT_MISMATCH',
  22: 'POLICY_NOT_FOUND',
  23: 'INVALID_AMOUNT',
  24: 'INVOICE_MISMATCH',
  25: 'TOKEN_NOT_ALLOWED',
  26: 'TRANSFER_FAILED',
};

/** Pull a contract error code out of a thrown RPC/host error. */
export function decodeContractError(e: unknown): string | null {
  const s = typeof e === 'string' ? e : (e as Error)?.message ?? '';
  const m = s.match(/Error\(Contract,\s*#(\d+)\)/);
  return m ? CONTRACT_ERRORS[Number(m[1])] ?? `UNKNOWN_${m[1]}` : null;
}
