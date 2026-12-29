import type { AuditEntry, PendingChange, Supplier } from '@/types/api';
import { T } from './theme';

/** Readers for `AuditEntry.detail`, whose shape differs per action (and may be nested by the backend). */
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
export const str = (v: unknown): string | null => (typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint' ? String(v) : null);
export const detail = (e: AuditEntry, key: string): string | null => str(obj(e.detail)[key]);

export interface ChangeDetail { supplierId: string | null; oldDestination: string | null; newDestination: string | null; nonce: string | null }
export function changeOf(e: AuditEntry): ChangeDetail | null {
  if (!e.action.startsWith('destination_change')) return null;
  const d = obj(e.detail), c = { ...d, ...obj(d.change) };
  return { supplierId: str(c.supplierId), oldDestination: str(c.oldDestination), newDestination: str(c.newDestination ?? c.destination), nonce: str(c.nonce) };
}
/** Destination changes for one supplier, newest first. Falls back to matching addresses when the entry has no supplierId. */
export function changesFor(entries: AuditEntry[], s: Supplier) {
  return entries
    .flatMap((entry) => { const change = changeOf(entry); return change ? [{ entry, change }] : []; })
    .filter(({ change: c }) => (c.supplierId ? c.supplierId === s.supplierId : [c.oldDestination, c.newDestination].includes(s.payoutDestination)))
    .sort((a, b) => b.entry.createdAt.localeCompare(a.entry.createdAt));
}
/** The supplier-signed change still waiting for the buyer, if there is one. */
export function pendingChange(entries: AuditEntry[] | undefined, s: Supplier): { pending: PendingChange; txHash: string } | null {
  const last = entries && changesFor(entries, s)[0];
  if (!last || last.entry.action !== 'destination_change_requested' || !last.entry.txHash) return null;
  const { oldDestination, newDestination, nonce } = last.change;
  if (!newDestination || (oldDestination && oldDestination !== s.payoutDestination)) return null;
  return { pending: { oldDestination: s.payoutDestination, newDestination, nonce: nonce ?? '' }, txHash: last.entry.txHash };
}

const LABEL: Record<string, string> = {
  invoice_uploaded: 'Invoice uploaded', text_extracted: 'Text extracted', invoice_extracted: 'Fields extracted', invoice_screened: 'Invoice screened',
  invoice_approved: 'Invoice approved', payment_settled: 'Payment settled', invoice_settled: 'Payment settled', payment_blocked: 'Payment blocked',
  destination_change_requested: 'Destination change requested', destination_change_approved: 'Destination change approved',
  supplier_created: 'Supplier saved', supplier_registered: 'Supplier registered', supplier_suspended: 'Supplier suspended', supplier_reactivated: 'Supplier reactivated',
  registry_reconciled: 'Synced from the registry', invoice_submitted_onchain: 'Invoice recorded on-chain', proof_verified: 'Proof checked',
  treasury_supply: 'Supply to Blend', treasury_withdraw: 'Withdraw from Blend', treasury_fund: 'Testnet USDC funding', treasury_cctp_mint: 'CCTP mint',
  agent_payment: 'Agent payment received',
};
export const actionLabel = (a: string) => LABEL[a] ?? a.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export type AuditGroup = 'payments' | 'approvals' | 'changes' | 'screening' | 'suppliers' | 'treasury' | 'agents';
export function actionGroup(a: string): AuditGroup {
  if (a.startsWith('destination_change')) return 'changes';
  if (a.startsWith('supplier_') || a === 'registry_reconciled') return 'suppliers';
  if (a.startsWith('treasury_')) return 'treasury';
  if (a.startsWith('agent_')) return 'agents';
  if (a === 'invoice_approved') return 'approvals';
  if (a.includes('settled') || a.startsWith('payment')) return 'payments';
  return 'screening';
}
export const blockingCount = (e: AuditEntry) => {
  const f = obj(e.detail).findings;
  return Array.isArray(f) ? f.filter((x) => obj(x).severity === 'BLOCK').length : 0;
};
/** Timeline dot: green = settled or clean, red = blocked, ink = signed by someone, grey = the rest. */
export function actionTone(e: AuditEntry): string {
  if (e.action.includes('settled')) return T.green;
  if (e.action === 'invoice_screened') return blockingCount(e) ? T.red : T.green;
  if (e.action === 'payment_blocked') return T.red;
  return actionGroup(e.action) === 'approvals' || actionGroup(e.action) === 'changes' ? T.ink : T.mute;
}
export const invoiceIdOf = (e: AuditEntry) => e.invoiceId ?? e.invoiceDbId ?? null;
