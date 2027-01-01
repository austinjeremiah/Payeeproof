/**
 * An in-memory stand-in for Backend B, filled from /data. Only src/mocks and the landing
 * preview import it; the app itself only ever sees HTTP.
 */
import type {
  AgentPurchase, AuditEntry, CctpStatus, Extraction, FraudFinding, Invoice, InvoiceDetail, PendingChange, ReconRow, Reconciliation, Supplier, Treasury, Verdict,
} from '@/types/api';
import { formatDuration, minorToNumber, parseAmount, timeAgoLong } from '@/lib/format';
import meta from '@data/meta.json';
import suppliersJson from '@data/suppliers.json';
import invoicesJson from '@data/invoices.json';
import extractionsJson from '@data/extractions.json';
import findingsJson from '@data/findings.json';
import verdictsJson from '@data/verdicts.json';
import auditJson from '@data/audit.json';
import uploadsJson from '@data/uploads.json';
import treasuryJson from '@data/treasury.json';
import cctpJson from '@data/cctp.json';
import configJson from '@data/config.json';
import demoJson from '@data/demo.json';

export type Scenario = 'default' | 'demo-start' | 'empty';
export class MockError extends Error { constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); } }

export interface State {
  suppliers: Supplier[]; invoices: Invoice[]; audit: AuditEntry[]; treasury: Treasury;
  extractions: Record<string, Extraction>; findings: Record<string, FraudFinding[]>; verdicts: Record<string, Verdict>;
  pending: Record<string, PendingChange>; /** upload time per invoice still in the pipeline */ running: Record<string, number>;
  cctpChecks: Record<string, number>; ledger: number;
}

/** Fields appear one by one, then screening runs. Mirrors the pacing of the design. */
const FIELD_MS = 900, FIELDS = ['invoiceNumber', 'supplierNameRaw', 'amountMinor', 'dueDate', 'beneficiary'] as const, SCREEN_AT = FIELD_MS * 7;
const cooldownMs = configJson.policy.cooldownSecs * 1000;

export const randomHex = (n = 64) => Array.from(crypto.getRandomValues(new Uint8Array(n / 2)), (b) => b.toString(16).padStart(2, '0')).join('');
const clone = <T,>(v: unknown): T => JSON.parse(JSON.stringify(v)) as T;

/** Move every ISO timestamp by the same amount so relative times stay true whenever the data is loaded. */
function shift<T>(v: T, ms: number): T {
  if (typeof v === 'string') return (/^\d{4}-\d\d-\d\dT/.test(v) ? new Date(Date.parse(v) + ms).toISOString() : v) as T;
  if (Array.isArray(v)) return v.map((x) => shift(x, ms)) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shift(x, ms)])) as T;
  return v;
}

export function createState(scenario: Scenario = 'default', now = Date.now()): State {
  const s = shift(clone<State>({
    suppliers: suppliersJson, invoices: invoicesJson, audit: auditJson, treasury: treasuryJson, extractions: extractionsJson,
    findings: findingsJson, verdicts: verdictsJson, pending: {}, running: {}, cctpChecks: {}, ledger: 65934613,
  }), now - Date.parse(meta.referenceTime));
  if (scenario === 'empty') return { ...s, suppliers: [], invoices: [], audit: [], extractions: {}, findings: {}, verdicts: {} };
  if (scenario === 'demo-start') {
    // Everything before the attack: the tampered invoice has not arrived yet.
    const gone = s.invoices.filter((i) => i.fileName === demoJson.tamperedFile).map((i) => i.invoiceId);
    s.invoices = s.invoices.filter((i) => !gone.includes(i.invoiceId));
    s.audit = s.audit.filter((a) => !a.invoiceId || !gone.includes(a.invoiceId));
  }
  return s;
}

/** What the server keeps back: Stellar locks a reserve in XLM, and every transaction pays a fee. */
const XLM_KEPT = 10_0000000n;

export class MockDb {
  constructor(private s: State, private save: (s: State) => void = () => {}) {}
  reset(s: State) { this.s = s; this.save(s); }

  private log(action: string, o: { actor?: string; invoiceId?: string | null; detail?: Record<string, unknown>; tx?: boolean | string; at?: number } = {}) {
    const e: AuditEntry = {
      id: crypto.randomUUID(), invoiceId: o.invoiceId ?? null, actor: o.actor ?? 'system', action, detail: o.detail ?? {},
      txHash: o.tx ? (typeof o.tx === 'string' ? o.tx : randomHex()) : null, ledger: o.tx ? (this.s.ledger += 6) : null, createdAt: new Date(o.at ?? Date.now()).toISOString(),
    };
    this.s.audit.unshift(e);
    return e;
  }
  private inv(id: string) { const i = this.s.invoices.find((x) => x.invoiceId === id); if (!i) throw new MockError(404, 'INVOICE_NOT_FOUND', 'Invoice not found'); return i; }
  supplier(id: string) { const x = this.s.suppliers.find((y) => y.supplierId === id); if (!x) throw new MockError(404, 'SUPPLIER_NOT_FOUND', 'Supplier is not registered'); return x; }

  /** Advance any upload whose pipeline is due. Called before every read. */
  private advance() {
    for (const [id, t0] of Object.entries(this.s.running)) {
      const age = Date.now() - t0, i = this.inv(id), x = this.s.extractions[id];
      const logged = (a: string) => this.s.audit.some((e) => e.invoiceId === id && e.action === a);
      if (age >= FIELD_MS && !logged('text_extracted')) this.log('text_extracted', { invoiceId: id, at: t0 + FIELD_MS, detail: { engine: 'pymupdf', characters: x.rawText?.length ?? 1284 } });
      if (age >= FIELD_MS * 6 && !logged('invoice_extracted')) {
        Object.assign(i, { status: 'EXTRACTED', invoiceNumber: x.invoiceNumber, amountMinor: x.amountMinor, currency: x.currency, beneficiary: x.beneficiary, dueDate: x.dueDate });
        this.log('invoice_extracted', { invoiceId: id, at: t0 + FIELD_MS * 6, detail: { engine: x.engine, confidence: x.confidence } });
      }
      if (age >= SCREEN_AT) { delete this.s.running[id]; this.screen(id, t0 + SCREEN_AT); }
    }
    this.save(this.s);
  }

  // ── suppliers ──
  suppliers(q: { q?: string | null; status?: string | null } = {}) {
    const t = q.q?.toLowerCase();
    return this.s.suppliers.filter((x) => (!q.status || x.status === q.status) && (!t || `${x.legalName} ${x.taxId}`.toLowerCase().includes(t)));
  }
  async createSupplier(b: { legalName: string; taxId: string; payoutDestination: string; mldsaPublicKey?: string; generateKey?: boolean }, actor: string) {
    const bytes = new TextEncoder().encode(`${b.legalName.trim().toLowerCase()}\u001f${b.taxId.trim()}`);
    const supplierId = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((x) => x.toString(16).padStart(2, '0')).join('');
    if (this.s.suppliers.some((x) => x.supplierId === supplierId)) throw new MockError(409, 'SUPPLIER_EXISTS', 'Supplier already registered');
    const mldsaPublicKey = b.mldsaPublicKey ?? (b.generateKey ? randomHex(128) : null);
    const s: Supplier = {
      supplierId, legalName: b.legalName.trim(), taxId: b.taxId.trim(), payoutDestination: b.payoutDestination,
      mldsaPublicKey, status: mldsaPublicKey ? 'ACTIVE' : 'PENDING', metadataHash: randomHex(), nonce: '0', lastChangeAt: null, onChain: Boolean(mldsaPublicKey), createdAt: new Date().toISOString(),
      contactEmail: null, preferredCurrency: null,
    };
    this.s.suppliers.unshift(s);
    const txHash = s.onChain ? this.register(s, actor) : undefined;
    this.save(this.s);
    return { ...s, txHash };
  }
  private register(s: Supplier, actor: string) {
    return this.log('supplier_registered', { actor, tx: true, detail: { supplierId: s.supplierId, legalName: s.legalName, destination: s.payoutDestination } }).txHash!;
  }
  /** Generate the demo key and register the supplier on-chain with it. */
  addKey(id: string, actor: string) {
    const s = this.supplier(id);
    if (s.mldsaPublicKey) throw new MockError(409, 'VALIDATION_FAILED', 'This supplier already has a key');
    Object.assign(s, { mldsaPublicKey: randomHex(128), status: 'ACTIVE', onChain: true });
    const txHash = this.register(s, actor); this.save(this.s);
    return { ...s, txHash };
  }
  private setStatus(id: string, status: Supplier['status'], action: string, actor: string) {
    const s = this.supplier(id);
    if (!s.onChain) throw new MockError(409, 'SUPPLIER_NOT_FOUND', 'Not registered on-chain');
    s.status = status;
    const e = this.log(action, { actor, tx: true, detail: { supplierId: id, legalName: s.legalName } }); this.save(this.s);
    return { ...s, txHash: e.txHash! };
  }
  suspend(id: string, actor: string) {
    const r = this.setStatus(id, 'SUSPENDED', 'supplier_suspended', actor);
    // Reactivating does not bring old approvals back: they were given for a registry state that is gone.
    Object.values(this.s.verdicts).forEach((v) => { if (v.supplierId === id) v.registryHash += ':suspended'; }); this.save(this.s);
    return r;
  }
  reactivate(id: string, actor: string) { return this.setStatus(id, 'ACTIVE', 'supplier_reactivated', actor); }
  requestChange(id: string, newDestination: string, nonce?: number) {
    const s = this.supplier(id), n = Number(s.nonce) + 1;
    if (nonce !== undefined && nonce !== n) throw new MockError(409, 'INVALID_NONCE', 'Replay detected');
    if (!s.mldsaPublicKey) throw new MockError(409, 'UNAUTHORIZED', 'No ML-DSA-65 key on file');
    const change = { supplierId: id, oldDestination: s.payoutDestination, newDestination, nonce: String(n) };
    const e = this.log('destination_change_requested', { tx: true, detail: change });
    const pending: PendingChange = { oldDestination: change.oldDestination, newDestination, nonce: change.nonce, requestedAt: e.createdAt };
    this.s.pending[id] = pending; this.save(this.s);
    return { pending, txHash: e.txHash! };
  }
  approveChange(id: string, actor: string) {
    const p = this.s.pending[id], s = this.supplier(id);
    if (!p) throw new MockError(409, 'NO_PENDING_CHANGE', 'Nothing to approve');
    Object.assign(s, { payoutDestination: p.newDestination, nonce: String(p.nonce), lastChangeAt: new Date().toISOString() });
    delete this.s.pending[id];
    const e = this.log('destination_change_approved', { actor, tx: true, detail: { supplierId: id, ...p } });
    this.save(this.s);
    return { destination: s.payoutDestination, txHash: e.txHash! };
  }

  // ── invoices ──
  invoices(q: { status?: string | null; supplierId?: string | null } = {}) {
    this.advance();
    return this.s.invoices.filter((i) => (!q.status || i.status === q.status) && (!q.supplierId || i.supplierId === q.supplierId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  invoice(id: string): InvoiceDetail {
    this.advance();
    const i = this.inv(id), t0 = this.s.running[id];
    let extraction: Extraction | null = this.s.extractions[id] ?? null;
    if (extraction && t0) {
      const n = Math.min(FIELDS.length, Math.floor((Date.now() - t0) / FIELD_MS));
      const part = { ...extraction } as Extraction;
      FIELDS.slice(n).forEach((k) => { (part as unknown as Record<string, unknown>)[k] = null; });
      if (n < 5) part.engine = 'pymupdf';
      extraction = n ? part : null;
    }
    return { ...i, findings: t0 ? [] : this.s.findings[id] ?? [], extraction, verdict: this.s.verdicts[id] ?? null };
  }
  upload(file: { name: string; size: number }, supplierId: string | null, actor: string) {
    const tpl = clone<Record<string, { extraction: Extraction; supplierId: string }>>(uploadsJson);
    const t = tpl[file.name] ?? tpl.default, id = crypto.randomUUID(), now = Date.now();
    t.extraction.invoiceNumber ??= `INV-${String(now).slice(-6)}`;
    const docSha256 = randomHex();
    this.s.invoices.unshift({
      invoiceId: id, invoiceHash: randomHex(), supplierId: supplierId ?? (this.s.suppliers.some((s) => s.supplierId === t.supplierId) ? t.supplierId : null), invoiceNumber: null, amountMinor: null, currency: null, beneficiary: null,
      dueDate: null, docSha256, fileName: file.name, status: 'UPLOADED', verdictId: null, settlementTxHash: null, createdAt: new Date(now).toISOString(), autopilot: null, arrival: { source: 'upload', from: null, senderVerified: null, senderNote: null },
    });
    this.s.extractions[id] = t.extraction; this.s.running[id] = now;
    this.log('invoice_uploaded', { actor, invoiceId: id, detail: { fileName: file.name, docSha256, duplicateOf: null } });
    this.save(this.s);
    return { invoiceId: id, status: 'UPLOADED' as const, jobId: crypto.randomUUID(), duplicateOf: null };
  }
  /** Other uploads of the same supplier's invoice number. */
  private copies(i: Invoice) { return this.s.invoices.filter((x) => x !== i && i.supplierId && i.invoiceNumber && x.supplierId === i.supplierId && x.invoiceNumber === i.invoiceNumber); }
  screen(id: string, at = Date.now()) {
    const i = this.inv(id), s = this.s.suppliers.find((x) => x.supplierId === i.supplierId), f: FraudFinding[] = [];
    if (i.status === 'SETTLED') throw new MockError(409, 'INVOICE_ALREADY_SETTLED', 'Already paid');
    const paidCopy = this.copies(i).some((x) => x.status === 'SETTLED');
    const add = (code: FraudFinding['code'], severity: FraudFinding['severity'], expected: string, observed: string, detail: string) => f.push({ findingId: crypto.randomUUID(), code, severity, expected, observed, detail });
    if (!s) add('UNREGISTERED_SUPPLIER', 'BLOCK', 'a registered supplier', this.s.extractions[id]?.supplierNameRaw ?? 'unknown', 'No registered supplier matches this invoice. Register the supplier before paying.');
    else {
      if (s.status === 'SUSPENDED') add('SUPPLIER_SUSPENDED', 'BLOCK', 'ACTIVE', 'SUSPENDED', `${s.legalName} is suspended. Payments to this supplier are frozen.`);
      if (i.beneficiary !== s.payoutDestination) add('BENEFICIARY_MISMATCH', 'BLOCK', s.payoutDestination, i.beneficiary ?? '', `This invoice asks to be paid to an address ${s.legalName} has never authorised. The supplier’s registered payout address is unchanged and no signed destination change is pending.`);
      if (paidCopy) add('DUPLICATE_INVOICE', 'BLOCK', 'an invoice number that was not paid before', `${i.invoiceNumber} is already paid`, 'An invoice from this supplier with the same number was already paid. Paying this copy would pay it twice.');
      if (s.lastChangeAt && at - Date.parse(s.lastChangeAt) < cooldownMs) add('DESTINATION_RECENTLY_CHANGED', 'WARN', `no address change in the last ${formatDuration(cooldownMs / 1000)}`, `changed ${timeAgoLong(s.lastChangeAt, at)}`, `${s.legalName}’s payout address was changed very recently. This is the classic shape of a compromised-supplier attack even when the change was properly signed. Confirm out of band before releasing funds.`);
    }
    // Re-screening after approval discards the verdict, so a stale approval can be redone.
    delete this.s.verdicts[id]; i.verdictId = null; i.status = f.some((x) => x.severity === 'BLOCK') ? 'BLOCKED' : 'VERIFIED';
    this.s.findings[id] = f;
    this.log('invoice_screened', { invoiceId: id, at, detail: { findings: f.map(({ code, severity }) => ({ code, severity })), status: i.status } });
    this.save(this.s);
    return { status: i.status, findings: f };
  }
  /** Same checks for the prepare and submit steps, so a refusal shows before the signing prompt. */
  canApprove(id: string, confirmText?: string) {
    const i = this.inv(id);
    if (i.status === 'BLOCKED') throw new MockError(409, this.s.findings[id]?.find((f) => f.severity === 'BLOCK')?.code ?? 'BENEFICIARY_MISMATCH', 'Blocked');
    if (i.status !== 'VERIFIED') throw new MockError(409, i.status === 'SETTLED' ? 'INVOICE_ALREADY_SETTLED' : i.status === 'APPROVED' ? 'VALIDATION_FAILED' : 'NOT_SCREENED', 'Not awaiting approval');
    if (this.s.findings[id]?.some((f) => f.severity === 'WARN') && confirmText?.trim() !== 'APPROVE') throw new MockError(409, 'CONFIRMATION_REQUIRED', 'Typed confirmation required');
    return i;
  }
  approve(id: string, actor: string, confirmText?: string) {
    const i = this.canApprove(id, confirmText), v: Verdict = {
      verdictId: randomHex(), invoiceHash: i.invoiceHash ?? '', supplierId: i.supplierId ?? '', policyHash: randomHex(), intentHash: randomHex(), registryHash: this.registryHash(i.supplierId), contextHash: randomHex(),
      allowed: true, reason: 'allowed', expiry: String(Math.floor(Date.now() / 1000) + 3600),
    };
    Object.assign(i, { status: 'APPROVED', verdictId: v.verdictId }); this.s.verdicts[id] = v;
    const e = this.log('invoice_approved', { actor, invoiceId: id, tx: true, detail: { verdictId: v.verdictId } });
    this.save(this.s);
    return { verdictId: v.verdictId, status: i.status, txHash: e.txHash! };
  }
  private registryHash(id: string | null) { const s = this.s.suppliers.find((x) => x.supplierId === id); return s ? `${s.payoutDestination}:${s.nonce}:${s.status}` : ''; }
  canPay(id: string) {
    const i = this.inv(id), s = this.supplier(i.supplierId ?? ''), v = this.s.verdicts[id];
    if (i.status === 'SETTLED') throw new MockError(409, 'INVOICE_ALREADY_SETTLED', 'Already paid');
    if (i.status !== 'APPROVED' || !v) throw new MockError(409, 'VERDICT_NOT_FOUND', 'Approve first');
    if (s.status === 'SUSPENDED') throw new MockError(409, 'SUPPLIER_SUSPENDED', 'Suspended');
    // The time-of-check/time-of-use guard: the registry moved after approval.
    if (v.registryHash.includes(':') && v.registryHash !== this.registryHash(i.supplierId)) throw new MockError(409, 'VERDICT_STALE', 'Supplier details changed after approval');
    if (i.beneficiary !== s.payoutDestination) throw new MockError(409, 'BENEFICIARY_MISMATCH', 'Beneficiary mismatch');
    return i;
  }
  pay(id: string, mode: string, actor: string) {
    const i = this.canPay(id), txHash = randomHex();
    Object.assign(i, { status: 'SETTLED', settlementTxHash: txHash });
    const usdc = this.s.treasury.balances.find((b) => b.currency === i.currency);
    if (usdc) usdc.amountMinor = (BigInt(usdc.amountMinor) - BigInt(i.amountMinor ?? 0)).toString();
    this.log('payment_settled', { actor, invoiceId: id, tx: txHash, detail: { mode, amountMinor: i.amountMinor, currency: i.currency, beneficiary: i.beneficiary } });
    for (const x of this.copies(i)) if (['VERIFIED', 'APPROVED', 'BLOCKED'].includes(x.status)) this.screen(x.invoiceId);
    this.save(this.s);
    return { txHash, status: i.status };
  }
  verdict(id: string) { const v = Object.values(this.s.verdicts).find((x) => x.verdictId === id); if (!v) throw new MockError(404, 'VERDICT_NOT_FOUND', 'Approval not found'); return v; }

  // ── assurance ──
  reconciliation(from?: string | null, to?: string | null): Reconciliation {
    const list = this.invoices().filter((i) => (!from || i.createdAt >= new Date(from).toISOString()) && (!to || i.createdAt <= new Date(to).toISOString()));
    const rows = list.map((i): ReconRow => {
      const s = this.s.suppliers.find((x) => x.supplierId === i.supplierId), settled = i.status === 'SETTLED';
      return {
        invoiceId: i.invoiceId, invoiceNumber: i.invoiceNumber, supplier: s?.legalName ?? '(unmatched)',
        documentSays: { amountMinor: i.amountMinor, beneficiary: i.beneficiary, currency: i.currency }, registrySays: { destination: s?.payoutDestination ?? null, status: s?.status ?? null },
        ledgerDid: { settled, amountMinor: settled ? i.amountMinor : null, txHash: i.settlementTxHash }, status: i.status,
        blockingFindings: (this.s.findings[i.invoiceId] ?? []).filter((f) => f.severity === 'BLOCK').map((f) => f.code), matched: settled && i.beneficiary === s?.payoutDestination,
      };
    });
    const blocked = list.filter((i) => i.status === 'BLOCKED');
    return { rows, summary: { total: rows.length, settled: rows.filter((r) => r.ledgerDid.settled).length, blocked: blocked.length, valueProtectedMinor: blocked.reduce((n, i) => n + BigInt(i.amountMinor ?? 0), 0n).toString() } };
  }
  audit(invoiceId?: string | null) { this.advance(); return this.s.audit.filter((e) => !invoiceId || e.invoiceId === invoiceId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }

  // ── treasury ──
  treasury() {
    const spare = BigInt(this.balance(this.s.treasury.lendCurrency).amountMinor) - XLM_KEPT;
    return { ...this.s.treasury, lendableMinor: String(spare > 0n ? spare : 0n) };
  }
  private balance(currency: string) { return this.s.treasury.balances.find((b) => b.currency === currency)!; }
  move(kind: 'supply' | 'withdraw', amountMinor: string, actor: string) {
    const t = this.s.treasury, held = this.balance(t.lendCurrency), pos = t.blendPosition!, n = BigInt(amountMinor || 0) * (kind === 'supply' ? 1n : -1n);
    const supplied = BigInt(pos.suppliedMinor) + n, earned = BigInt(pos.earnedMinor);
    if (n === 0n || n > BigInt(this.treasury().lendableMinor) || supplied + earned < 0n) throw new MockError(422, 'INVALID_AMOUNT', 'Amount exceeds the available balance');
    held.amountMinor = (BigInt(held.amountMinor) - n).toString();
    pos.bTokenMinor = (BigInt(pos.bTokenMinor) + BigInt(Math.round(minorToNumber(n) * 0.9955 * 1e7))).toString();
    // A withdrawal takes what was put in first, then what it earned.
    pos.suppliedMinor = String(supplied > 0n ? supplied : 0n);
    if (supplied < 0n) pos.earnedMinor = String(earned + supplied);
    const e = this.log(`treasury_${kind}`, { actor, tx: true, detail: { amountMinor, currency: t.lendCurrency } }); this.save(this.s);
    return { txHash: e.txHash!, amountMinor };
  }
  cctp(hash: string): CctpStatus {
    if (/^(0x)?0+$/.test(hash)) return { state: 'not_found' }; // an all-zero hash shows the unknown-burn state
    const n = (this.s.cctpChecks[hash] = (this.s.cctpChecks[hash] ?? 0) + 1); this.save(this.s);
    return n <= cctpJson.pendingChecks ? { state: 'pending' } : { state: 'complete', message: cctpJson.message, attestation: cctpJson.attestation, amountMinor: cctpJson.amountMinor };
  }
  mint(actor: string) {
    const usdc = this.balance('USDC'); usdc.amountMinor = (BigInt(usdc.amountMinor) + BigInt(cctpJson.amountMinor)).toString();
    const e = this.log('treasury_cctp_mint', { actor, tx: true, detail: { amountMinor: cctpJson.amountMinor, currency: 'USDC' } }); this.save(this.s);
    return { txHash: e.txHash! };
  }

  // ── agents ──
  /** What the server's demo agent gets for paying the 402. */
  purchase(supplierId: string, agent: string, price: { amount: string; currency: string; network: string }): AgentPurchase {
    const s = this.supplier(supplierId), { amount, currency, network } = price;
    const e = this.log('agent_payment', { actor: agent, tx: true, detail: { protocol: 'mpp', payer: agent, resource: 'supplier-verification', amountMinor: parseAmount(amount), currency } });
    this.save(this.s);
    return {
      agent, amount, currency, txHash: e.txHash!,
      attestation: {
        supplierId, registered: s.onChain, status: s.status, payoutDestination: s.payoutDestination, destinationLastChangedAt: s.lastChangeAt,
        postQuantumKeyBound: Boolean(s.mldsaPublicKey), source: 'chain', observedAt: e.createdAt, network,
      },
      signature: { algorithm: 'ed25519', signer: agent, value: randomHex(128), payloadSha256: randomHex() },
    };
  }
}
