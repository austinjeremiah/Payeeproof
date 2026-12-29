import { z } from 'zod';

// ── the envelope every route returns, per 00-CONTRACT.md §10 ──
export type ApiResponse<T> =
  | { ok: true; data: T; meta?: { requestId: string; tookMs: number } }
  | {
      ok: false;
      error: { code: string; message: string; details?: unknown };
      meta?: { requestId: string };
    };

export const SupplierStatus = z.enum(['PENDING', 'ACTIVE', 'SUSPENDED']);
export type SupplierStatus = z.infer<typeof SupplierStatus>;

export const InvoiceStatus = z.enum([
  'UPLOADED',
  'EXTRACTED',
  'EXTRACTION_FAILED',
  'VERIFIED',
  'BLOCKED',
  'APPROVED',
  'SETTLED',
  'SETTLEMENT_FAILED',
]);
export type InvoiceStatus = z.infer<typeof InvoiceStatus>;

export const FindingCode = z.enum([
  'BENEFICIARY_MISMATCH',
  'UNREGISTERED_SUPPLIER',
  'AMOUNT_OVER_POLICY',
  'DUPLICATE_INVOICE',
  'SUPPLIER_SUSPENDED',
  'DESTINATION_RECENTLY_CHANGED',
  'CURRENCY_MISMATCH',
]);
export type FindingCode = z.infer<typeof FindingCode>;

export const Severity = z.enum(['BLOCK', 'WARN', 'INFO']);
export type Severity = z.infer<typeof Severity>;

export const Supplier = z.object({
  supplierId: z.string(),
  legalName: z.string(),
  taxId: z.string(),
  payoutDestination: z.string(),
  mldsaPublicKey: z.string().nullable(),
  status: SupplierStatus,
  metadataHash: z.string(),
  nonce: z.string(), // bigint over the wire
  lastChangeAt: z.string().nullable(),
  onChain: z.boolean(),
  createdAt: z.string(),
});
export type Supplier = z.infer<typeof Supplier>;

export const Extraction = z.object({
  invoiceNumber: z.string().nullable(),
  supplierNameRaw: z.string().nullable(),
  amountRaw: z.string().nullable(),
  amountMinor: z.string().nullable(),
  currency: z.string().nullable(),
  beneficiary: z.string().nullable(),
  dueDate: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  engine: z.enum(['pymupdf', 'tesseract', 'vision', 'hybrid']),
  rawText: z.string().optional(),
});
export type Extraction = z.infer<typeof Extraction>;

export const FraudFinding = z.object({
  findingId: z.string(),
  code: FindingCode,
  severity: Severity,
  expected: z.string(),
  observed: z.string(),
  detail: z.string(),
});
export type FraudFinding = z.infer<typeof FraudFinding>;

export const Invoice = z.object({
  invoiceId: z.string(),
  invoiceHash: z.string().nullable(),
  supplierId: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  amountMinor: z.string().nullable(),
  currency: z.string().nullable(),
  beneficiary: z.string().nullable(),
  dueDate: z.string().nullable(),
  docSha256: z.string(),
  fileName: z.string(),
  status: InvoiceStatus,
  verdictId: z.string().nullable(),
  settlementTxHash: z.string().nullable(),
  createdAt: z.string(),
});
export type Invoice = z.infer<typeof Invoice>;

export const Verdict = z.object({
  verdictId: z.string(),
  invoiceHash: z.string(),
  supplierId: z.string(),
  policyHash: z.string(),
  intentHash: z.string(),
  registryHash: z.string(),
  contextHash: z.string(),
  allowed: z.boolean(),
  reason: z.string(),
  expiry: z.string(),
});
export type Verdict = z.infer<typeof Verdict>;

export const AuditEntry = z.object({
  id: z.string(),
  invoiceId: z.string().nullable(),
  actor: z.string(),
  action: z.string(),
  detail: z.unknown().nullable(),
  txHash: z.string().nullable(),
  ledger: z.number().nullable(),
  createdAt: z.string(),
});
export type AuditEntry = z.infer<typeof AuditEntry>;

export const ReconRow = z.object({
  invoiceId: z.string(),
  invoiceNumber: z.string().nullable(),
  supplier: z.string(),
  documentSays: z.object({
    amountMinor: z.string().nullable(),
    beneficiary: z.string().nullable(),
    currency: z.string().nullable(),
  }),
  registrySays: z.object({
    destination: z.string().nullable(),
    status: SupplierStatus.nullable(),
  }),
  ledgerDid: z.object({
    settled: z.boolean(),
    amountMinor: z.string().nullable(),
    txHash: z.string().nullable(),
  }),
  status: InvoiceStatus,
  blockingFindings: z.array(FindingCode),
  matched: z.boolean(),
});
export type ReconRow = z.infer<typeof ReconRow>;

// ── request bodies ──
export const CreateSupplierBody = z.object({
  legalName: z.string().min(2),
  taxId: z.string().min(2),
  payoutDestination: z.string().min(56),
  mldsaPublicKey: z.string().optional(),
  generateKey: z.boolean().default(false),
});
export type CreateSupplierBody = z.infer<typeof CreateSupplierBody>;

export const DestinationChangeBody = z.object({
  newDestination: z.string().min(56),
  signature: z.string().optional(), // base64url; omitted ⇒ server signs with the demo seed
  nonce: z.coerce.number().int().positive().optional(),
});
export type DestinationChangeBody = z.infer<typeof DestinationChangeBody>;

export const ApproveInvoiceBody = z.object({
  authEntryXdr: z.string().optional(),
  confirmText: z.string().optional(),
});
export type ApproveInvoiceBody = z.infer<typeof ApproveInvoiceBody>;

export const PayInvoiceBody = z.object({
  mode: z.enum(['public', 'confidential']).default('public'),
  authEntryXdr: z.string().optional(),
});
export type PayInvoiceBody = z.infer<typeof PayInvoiceBody>;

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

/** Pull a contract error code out of a thrown RPC/host error string. */
export function decodeContractError(e: unknown): string | null {
  const s = typeof e === 'string' ? e : (e as Error)?.message ?? '';
  const m = s.match(/Error\(Contract,\s*#(\d+)\)/);
  return m ? CONTRACT_ERRORS[Number(m[1])] ?? `UNKNOWN_${m[1]}` : null;
}
