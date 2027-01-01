/**
 * Wire types. These mirror packages/shared-types (BACKEND-B §B2.1) and the REST
 * contract (00-CONTRACT §10) field for field. When the shared package exists,
 * replace this file with a re-export of it.
 */
export type SupplierStatus = 'PENDING' | 'ACTIVE' | 'SUSPENDED';
export type InvoiceStatus =
  | 'UPLOADED' | 'EXTRACTED' | 'EXTRACTION_FAILED' | 'VERIFIED'
  | 'BLOCKED' | 'APPROVED' | 'SETTLED' | 'SETTLEMENT_FAILED';
export type FindingCode =
  | 'BENEFICIARY_MISMATCH' | 'UNREGISTERED_SUPPLIER' | 'AMOUNT_OVER_POLICY' | 'DUPLICATE_INVOICE'
  | 'SUPPLIER_SUSPENDED' | 'DESTINATION_RECENTLY_CHANGED' | 'CURRENCY_MISMATCH';
export type Severity = 'BLOCK' | 'WARN' | 'INFO';

export type ApiResponse<T> =
  | { ok: true; data: T; meta?: { requestId: string; tookMs: number } }
  | { ok: false; error: { code: string; message: string; details?: unknown }; meta?: { requestId: string } };

export interface Paged<T> { items: T[]; total: number }

export interface Supplier {
  supplierId: string; legalName: string; taxId: string; payoutDestination: string;
  mldsaPublicKey: string | null; status: SupplierStatus; metadataHash: string;
  /** bigint over the wire */
  nonce: string; lastChangeAt: string | null; onChain: boolean; createdAt: string;
  /** The address this supplier's invoices arrive from. Evidence, not authority. */
  contactEmail: string | null;
  /** What it is registered to be paid in. An invoice in anything else is held. */
  preferredCurrency: string | null;
}

export interface Extraction {
  invoiceNumber: string | null; supplierNameRaw: string | null; amountRaw: string | null;
  amountMinor: string | null; currency: string | null; beneficiary: string | null; dueDate: string | null;
  confidence: number; engine: 'pymupdf' | 'tesseract' | 'vision' | 'hybrid'; rawText?: string;
}

export interface FraudFinding {
  findingId: string; code: FindingCode; severity: Severity; expected: string; observed: string; detail: string;
}

export interface Invoice {
  invoiceId: string; invoiceHash: string | null; supplierId: string | null; invoiceNumber: string | null;
  /** integer minor units, 7 decimals, as a decimal string */
  amountMinor: string | null; currency: string | null; beneficiary: string | null; dueDate: string | null;
  docSha256: string; fileName: string; status: InvoiceStatus; verdictId: string | null;
  settlementTxHash: string | null; createdAt: string;
  /** What autopilot decided, or null when it never looked at this invoice. */
  autopilot: AutopilotDecision | null;
  /** How it reached us, and what is known about who sent it. Missing in the sample data. */
  arrival?: InvoiceArrival;
}

export interface InvoiceArrival {
  source: 'upload' | 'email' | string;
  /** The address it was emailed from, when it was emailed. */
  from: string | null;
  /**
   * Did that email survive DKIM and come from an address a supplier is
   * registered to invoice from. Null for an upload. It authorises nothing:
   * the payout address is still checked against the chain either way.
   */
  senderVerified: boolean | null;
  senderNote: string | null;
}

/** Autopilot's three outcomes. Only PAY moves money; the other two escalate. */
export type AutopilotOutcome = 'PAY' | 'HOLD' | 'BLOCK';

export interface AutopilotDecision {
  outcome: AutopilotOutcome;
  /** Plain English: which gate decided, and what it saw. */
  reason: string | null;
  decidedAt: string | null;
}

/** The authority a buyer grants autopilot over one supplier. */
export interface AutopilotPolicy {
  supplierId: string; legalName: string; enabled: boolean;
  /** Ceiling per invoice, integer minor units as a decimal string. */
  maxAmountMinor: string; allowedCurrencies: string[];
  expiresAt: string | null; grantedBy: string | null;
  recentDecisions: Array<{
    invoiceId: string; invoiceNumber: string | null; amountMinor: string | null;
    outcome: AutopilotOutcome; reason: string | null; decidedAt: string | null; txHash: string | null;
  }>;
  /** One sentence a person can read back before granting it. */
  summary?: string;
}

export interface AutopilotBody {
  enabled: boolean; maxAmountMinor?: string; allowedCurrencies?: string[]; expiresAt?: string;
}

/** An answer from the copilot, with the tools it called so it can be checked. */
export interface CopilotAnswer {
  answer: string;
  steps: Array<{ tool: string; input: unknown }>;
}

export interface Verdict {
  verdictId: string; invoiceHash: string; supplierId: string; policyHash: string; intentHash: string;
  registryHash: string; contextHash: string; allowed: boolean; reason: string; expiry: string;
}

export interface InvoiceDetail extends Invoice {
  findings: FraudFinding[]; extraction: Extraction | null; verdict: Verdict | null;
}

export interface Health {
  status: 'healthy' | 'degraded'; chain: { ok: boolean } | boolean; db: boolean; redis: boolean;
  protocol?: number; mockChain?: boolean; fixtures?: boolean;
}

export interface Config {
  network: { passphrase: string; rpcUrl: string; explorerBase: string };
  contracts: Record<string, string>;
  external: { usdcSac: string; smartAccountWasmHash: string; webauthnVerifier: string; cctpForwarder: string; blendPool: string };
  features: { confidential: boolean; proofs: boolean; treasury: boolean; agentPayments: boolean };
  policy: { cooldownSecs: number };
  /** the accounts the server signs with, null when it holds no key for them */
  wallets: { buyer: string | null; agent: string | null };
  mode: { mockChain: boolean; fixtures: boolean; signer: 'platform' | 'passkey'; extraction: 'vision' | 'text-only' };
}

export interface PendingChange {
  oldDestination: string; newDestination: string; nonce: string | number; requestedAt?: string;
}

export interface CreateSupplierBody { legalName: string; taxId: string; payoutDestination: string; mldsaPublicKey?: string; generateKey?: boolean }
export interface UploadResult { invoiceId: string; status: InvoiceStatus; jobId: string; duplicateOf?: string | null }
export interface ScreenResult { status: InvoiceStatus; findings: FraudFinding[] }
export interface ApproveResult { verdictId: string; status: InvoiceStatus; txHash?: string }
export interface PayResult { txHash: string; status: InvoiceStatus }
export type PayMode = 'public' | 'confidential';

/** Response of every `<action>/prepare` route (BACKEND-B §B8.2). */
export interface PreparedInvocation {
  txXdr: string; authEntries: string[]; minResourceFee?: string; summary: { contractId: string; method: string };
}

export interface Treasury {
  /** the account that holds the balances */
  owner: string;
  balances: { currency: string; amountMinor: string }[];
  /** what the Blend pool takes; invoices are paid from the USDC balance */
  lendCurrency: string;
  /** the most that can be lent now; the server keeps some back for Stellar's reserve and fees */
  lendableMinor: string;
  blendPosition: { poolId: string; currency: string; suppliedMinor: string; earnedMinor: string; bTokenMinor: string } | null;
  /** fraction: 0.042 = 4.2% */
  yieldApy: number | null;
}
export interface CctpStatus { state: 'pending' | 'complete' | 'not_found'; attestation?: string | null; message?: string | null; amountMinor?: string }

/** Where a burn may start. The destination is always Stellar. */
export type CctpSource = 'ethereum-sepolia' | 'base-sepolia';
/** fast is attested in seconds and costs basis points; standard is free and waits for finality. */
export type CctpSpeed = 'fast' | 'standard';

export interface CctpBurnBody {
  amountMinor: string; recipient: string; sourceChain?: CctpSource; speed?: CctpSpeed;
}

export interface CctpBurnResult {
  txHash: string; amountMinor: string; recipient: string; from: string;
  sourceChain: CctpSource; speed: CctpSpeed;
  /** What Circle was authorised to take, in minor units. */
  maxFeeMinor: string;
}

export interface CctpTrustline { added: boolean; txHash?: string; reason: string }

export interface ReconRow {
  invoiceId: string; invoiceNumber: string | null; supplier: string;
  documentSays: { amountMinor: string | null; beneficiary: string | null; currency: string | null };
  registrySays: { destination: string | null; status: SupplierStatus | null };
  ledgerDid: { settled: boolean; amountMinor: string | null; txHash: string | null };
  status: InvoiceStatus; blockingFindings: FindingCode[]; matched: boolean;
}
export interface Reconciliation {
  rows: ReconRow[]; summary: { total: number; settled: number; blocked: number; valueProtectedMinor: string };
}

export interface AuditEntry {
  id: string; invoiceId?: string | null; invoiceDbId?: string | null; actor: string; action: string;
  detail: Record<string, unknown> | null; txHash: string | null; ledger: number | null; createdAt: string;
}

export interface AgentService {
  id: string; description: string; price: { amount: string; currency: string; network: string }; protocols: string[]; endpoint: string;
}
export interface AgentCatalog { version: string; services: AgentService[] }
/** What the server's demo agent got for its payment. */
export interface AgentPurchase {
  agent: string; amount: string; currency: string; txHash: string;
  attestation: {
    supplierId: string; registered: boolean; status: SupplierStatus | null; payoutDestination: string | null; destinationLastChangedAt: string | null;
    postQuantumKeyBound: boolean; source: string; observedAt: string; network: string;
  };
  signature: { algorithm: string; signer: string; value: string; payloadSha256: string };
}

/** One run of the guided demo. File names and the invoice number are new in every run. */
export interface DemoRun {
  supplier: { legalName: string; taxId: string; payoutDestination: string };
  invoiceNumber: string; amountMinor: string; currency: string; dueDate: string; cleanFile: string; tamperedFile: string;
}
