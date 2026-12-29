import type { InvoiceDetail, Supplier } from '@/types/api';
import { IN_FLIGHT } from '@/hooks/queries';

export const isReading = (i: InvoiceDetail) => IN_FLIGHT.includes(i.status);

/**
 * The values the page draws. While the pipeline runs only what has been extracted so far counts,
 * so each one appears as it is read; afterwards the invoice record is the authority.
 */
export function readFields(i: InvoiceDetail, supplier: Supplier | undefined) {
  const x = i.extraction;
  const pick = <K extends 'invoiceNumber' | 'amountMinor' | 'dueDate' | 'beneficiary' | 'currency'>(k: K) =>
    isReading(i) ? x?.[k] ?? null : i[k] ?? x?.[k] ?? null;
  return {
    number: pick('invoiceNumber'),
    supplierName: isReading(i) ? x?.supplierNameRaw ?? null : x?.supplierNameRaw ?? supplier?.legalName ?? null,
    amountMinor: pick('amountMinor'),
    currency: pick('currency') ?? 'USDC',
    dueDate: pick('dueDate'),
    beneficiary: pick('beneficiary'),
  };
}
export type Fields = ReturnType<typeof readFields>;

export function readingProgress(i: InvoiceDetail) {
  const x = i.extraction;
  const found = [x?.invoiceNumber, x?.supplierNameRaw, x?.amountMinor, x?.dueDate, x?.beneficiary].filter((v) => v != null).length;
  const label = found < 2 ? 'Reading the document…' : found < 5 ? 'Understanding the fields…' : 'Checking against the registry…';
  // The sixth step is screening, which starts once the status says extraction is finished.
  const step = i.status === 'EXTRACTED' && found === 5 ? 6 : found;
  return { found, label, fraction: step / 6 };
}
