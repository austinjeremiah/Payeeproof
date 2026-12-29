import { invoiceHashOf, supplierId } from '@payeeproof/mldsa';
import type {
  AuditEntry,
  Extraction,
  FraudFinding,
  Invoice,
  ReconRow,
  Supplier,
  Verdict,
} from '@payeeproof/shared-types';

/**
 * Demo-shaped fixtures, not `"foo"` placeholders. Frontend builds every page
 * against these before the database exists (gate B2), so they must be the
 * same shape the real routes return later.
 *
 * Identifiers are COMPUTED with Backend A's canonical helpers rather than
 * hardcoded, so a fixture can never drift from what the live pipeline
 * produces for the same inputs.
 */

// Real testnet identities from backend/contracts/deployments/identities.md.
export const DEMO = {
  buyer: 'GAEL5BSXJ62QEZQ6TR7TVSVFCKODT4VAFJTWVCR6ST5PSF4HBCGYEZG2',
  goodDestination: 'GB74GYKRVFTUQHZ4EHELX37CVEE2SJ6GIOS2G3KF75CBESEPDK3E4ZG5',
  attackerDestination: 'GB6JBESSNWES4HL3BHJUCBJWKDQ2BZJHCGHEKKXMEQUYUTIHYLXHADX2',
} as const;

const LEGAL_NAME = 'Northwind Components Ltd';
const TAX_ID = 'GB-1234567';
const INVOICE_NUMBER = 'NW-2026-0481';
const AMOUNT_MINOR = 50_000_000_000n; // $5,000.00 at 7 decimals
const DUE_DATE = new Date('2027-01-28T00:00:00Z');

export const SUPPLIER_ID = supplierId(LEGAL_NAME, TAX_ID);

/** Same supplier, same amount — only the payout address differs. */
export const INVOICE_HASH_CLEAN = invoiceHashOf({
  supplierId: SUPPLIER_ID,
  invoiceNumber: INVOICE_NUMBER,
  amountMinor: AMOUNT_MINOR,
  currency: 'USDC',
  beneficiary: DEMO.goodDestination,
  dueDate: DUE_DATE,
});

export const INVOICE_HASH_TAMPERED = invoiceHashOf({
  supplierId: SUPPLIER_ID,
  invoiceNumber: INVOICE_NUMBER,
  amountMinor: AMOUNT_MINOR,
  currency: 'USDC',
  beneficiary: DEMO.attackerDestination,
  dueDate: DUE_DATE,
});

const CREATED_AT = '2026-12-28T18:39:00.000Z';

export const SUPPLIER_NORTHWIND: Supplier = {
  supplierId: SUPPLIER_ID,
  legalName: LEGAL_NAME,
  taxId: TAX_ID,
  payoutDestination: DEMO.goodDestination,
  mldsaPublicKey: Buffer.alloc(1952, 7).toString('base64url'),
  status: 'ACTIVE',
  metadataHash: '00'.repeat(32),
  nonce: '0',
  lastChangeAt: null,
  onChain: true,
  createdAt: CREATED_AT,
};

export const SUPPLIER_ACME: Supplier = {
  supplierId: supplierId('Acme Fabrication GmbH', 'DE-7654321'),
  legalName: 'Acme Fabrication GmbH',
  taxId: 'DE-7654321',
  payoutDestination: DEMO.buyer,
  mldsaPublicKey: null, // no post-quantum key yet — a real risk state for the UI
  status: 'PENDING',
  metadataHash: '00'.repeat(32),
  nonce: '0',
  lastChangeAt: null,
  onChain: false,
  createdAt: CREATED_AT,
};

export const INVOICE_CLEAN: Invoice = {
  invoiceId: '11111111-1111-4111-8111-111111111111',
  invoiceHash: INVOICE_HASH_CLEAN,
  supplierId: SUPPLIER_ID,
  invoiceNumber: INVOICE_NUMBER,
  amountMinor: AMOUNT_MINOR.toString(),
  currency: 'USDC',
  beneficiary: DEMO.goodDestination,
  dueDate: '2027-01-28',
  docSha256: 'aa'.repeat(32),
  fileName: 'northwind-NW-2026-0481.pdf',
  status: 'VERIFIED',
  verdictId: 'c9'.repeat(32),
  settlementTxHash: null,
  createdAt: CREATED_AT,
};

export const INVOICE_TAMPERED: Invoice = {
  ...INVOICE_CLEAN,
  invoiceId: '22222222-2222-4222-8222-222222222222',
  invoiceHash: INVOICE_HASH_TAMPERED,
  beneficiary: DEMO.attackerDestination,
  fileName: 'northwind-NW-2026-0481-REVISED.pdf',
  status: 'BLOCKED',
  verdictId: null,
  createdAt: '2026-12-28T18:40:00.000Z',
};

export const FINDING_MISMATCH: FraudFinding = {
  findingId: '33333333-3333-4333-8333-333333333333',
  code: 'BENEFICIARY_MISMATCH',
  severity: 'BLOCK',
  expected: DEMO.goodDestination,
  observed: DEMO.attackerDestination,
  detail:
    'This invoice asks to be paid to an address Northwind Components Ltd has never ' +
    'authorised. The registered payout address is unchanged and no signed ' +
    'destination change is pending. Paying this invoice would send funds to a ' +
    'third party.',
};

export const EXTRACTION_CLEAN: Extraction = {
  invoiceNumber: INVOICE_NUMBER,
  supplierNameRaw: 'Northwind Components Ltd',
  amountRaw: '5,000.00',
  amountMinor: AMOUNT_MINOR.toString(),
  currency: 'USDC',
  beneficiary: DEMO.goodDestination,
  dueDate: '2027-01-28',
  confidence: 0.94,
  engine: 'hybrid',
};

export const EXTRACTION_TAMPERED: Extraction = {
  ...EXTRACTION_CLEAN,
  beneficiary: DEMO.attackerDestination,
};

export const VERDICT_ALLOWED: Verdict = {
  verdictId: 'c9'.repeat(32),
  invoiceHash: INVOICE_HASH_CLEAN,
  supplierId: SUPPLIER_ID,
  policyHash: 'd1'.repeat(32),
  intentHash: 'e2'.repeat(32),
  registryHash: 'f3'.repeat(32),
  contextHash: '04'.repeat(32),
  allowed: true,
  reason: 'ok',
  expiry: String(Math.floor(Date.parse('2027-01-01T00:00:00Z') / 1000)),
};

export const AUDIT_ENTRIES: AuditEntry[] = [
  {
    id: '44444444-4444-4444-8444-444444444441',
    invoiceId: INVOICE_TAMPERED.invoiceId,
    actor: 'system',
    action: 'invoice_screened',
    detail: { findings: 1, status: 'BLOCKED' },
    txHash: null,
    ledger: null,
    createdAt: '2026-12-28T18:40:08.000Z',
  },
  {
    id: '44444444-4444-4444-8444-444444444442',
    invoiceId: INVOICE_CLEAN.invoiceId,
    actor: 'system',
    action: 'invoice_uploaded',
    detail: { fileName: INVOICE_CLEAN.fileName },
    txHash: null,
    ledger: null,
    createdAt: CREATED_AT,
  },
  {
    id: '44444444-4444-4444-8444-444444444443',
    invoiceId: null,
    actor: 'system',
    action: 'supplier_registered',
    detail: { legalName: LEGAL_NAME },
    // A real tx from Backend A's deploy log (backend/contracts/deployments/txs.md).
    txHash: '878782e1626850250af8074d0fbe50891a3a87ccfcfa01f6bb31f5bb3ef246b0',
    ledger: 1_234_567,
    createdAt: '2026-12-28T18:20:00.000Z',
  },
];

export const RECON_ROWS: ReconRow[] = [
  {
    invoiceId: INVOICE_CLEAN.invoiceId,
    invoiceNumber: INVOICE_NUMBER,
    supplier: LEGAL_NAME,
    documentSays: {
      amountMinor: AMOUNT_MINOR.toString(),
      beneficiary: DEMO.goodDestination,
      currency: 'USDC',
    },
    registrySays: { destination: DEMO.goodDestination, status: 'ACTIVE' },
    ledgerDid: { settled: false, amountMinor: null, txHash: null },
    status: 'VERIFIED',
    blockingFindings: [],
    matched: false,
  },
  {
    invoiceId: INVOICE_TAMPERED.invoiceId,
    invoiceNumber: INVOICE_NUMBER,
    supplier: LEGAL_NAME,
    documentSays: {
      amountMinor: AMOUNT_MINOR.toString(),
      beneficiary: DEMO.attackerDestination,
      currency: 'USDC',
    },
    registrySays: { destination: DEMO.goodDestination, status: 'ACTIVE' },
    ledgerDid: { settled: false, amountMinor: null, txHash: null },
    status: 'BLOCKED',
    blockingFindings: ['BENEFICIARY_MISMATCH'],
    matched: false,
  },
];

/**
 * The headline number for the dashboard: the sum of blocked invoice totals.
 * "$5,000 of fraudulent payment prevented."
 */
export const VALUE_PROTECTED_MINOR = AMOUNT_MINOR.toString();
