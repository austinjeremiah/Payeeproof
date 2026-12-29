import { formatAmount } from '@/lib/format';
import type { FindingCode, FraudFinding, Severity } from '@/types/api';

export const FINDING_TITLE: Record<FindingCode, string> = {
  BENEFICIARY_MISMATCH: 'Beneficiary mismatch', UNREGISTERED_SUPPLIER: 'Unregistered supplier', AMOUNT_OVER_POLICY: 'Amount over policy',
  DUPLICATE_INVOICE: 'Duplicate invoice', SUPPLIER_SUSPENDED: 'Supplier suspended', DESTINATION_RECENTLY_CHANGED: 'Destination recently changed',
  CURRENCY_MISMATCH: 'Currency mismatch',
};
/** The on-chain refusal for each blocking code, from 00-CONTRACT §12. A duplicate has none: the chain only knows exact copies. */
export const CONTRACT_ERROR: Partial<Record<FindingCode, [number: number, variant: string]>> = {
  BENEFICIARY_MISMATCH: [12, 'BeneficiaryMismatch'], UNREGISTERED_SUPPLIER: [4, 'SupplierNotFound'], SUPPLIER_SUSPENDED: [6, 'SupplierSuspended'],
  AMOUNT_OVER_POLICY: [13, 'AmountOverPolicy'], CURRENCY_MISMATCH: [14, 'CurrencyNotAllowed'],
};
/** Amounts in a finding are minor units. */
export const readable = (f: FraudFinding, v: string) => (f.code === 'AMOUNT_OVER_POLICY' ? v.replace(/\d+/, (n) => formatAmount(n)) : v);
const RANK: Record<Severity, number> = { BLOCK: 0, WARN: 1, INFO: 2 };
export const bySeverity = (xs: FraudFinding[]) => [...xs].sort((a, b) => RANK[a.severity] - RANK[b.severity]);
/** The blocking findings, the address mismatch first because it is the one that loses money. */
export const blocking = (xs: FraudFinding[]) =>
  xs.filter((f) => f.severity === 'BLOCK').sort((a, b) => Number(b.code === 'BENEFICIARY_MISMATCH') - Number(a.code === 'BENEFICIARY_MISMATCH'));
