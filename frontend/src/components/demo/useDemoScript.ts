'use client';
import { newestFirst } from '@/components/invoices/parts';
import { useAudit, useDemoRun, useInvoices, useSuppliers } from '@/hooks/queries';
import { useSigner } from '@/hooks/signer';
import { detail } from '@/lib/audit';
import { formatAmount } from '@/lib/format';
import type { AuditEntry, DemoRun, Invoice, InvoiceStatus, Supplier } from '@/types/api';

const SCREENED: InvoiceStatus[] = ['VERIFIED', 'BLOCKED', 'APPROVED', 'SETTLED', 'SETTLEMENT_FAILED'];
export const STEP_COUNT = 7;

export interface Step { title: string; note?: string; done: boolean; txHash?: string | null }

function stepsFor(run: DemoRun, invoices: Invoice[], suppliers: Supplier[], entries: AuditEntry[] | undefined, approveWith: string) {
  const supplier = suppliers.find((s) => s.legalName === run.supplier.legalName);
  const sorted = newestFirst(invoices);
  const clean = sorted.find((i) => i.fileName === run.cleanFile), tampered = sorted.find((i) => i.fileName === run.tamperedFile);
  const registered = supplier && entries?.find((e) => e.action === 'supplier_registered' && detail(e, 'supplierId') === supplier.supplierId);
  const status = tampered?.status;
  const steps: Step[] = [
    { title: 'Register the supplier', note: `${run.supplier.legalName} + ML-DSA-65 key`, done: Boolean(supplier), txHash: registered?.txHash },
    { title: 'Upload the legitimate invoice', note: `${run.invoiceNumber} · ${formatAmount(run.amountMinor)} ${run.currency}`, done: Boolean(clean) },
    { title: 'Upload the tampered invoice', note: 'Same invoice, an address the supplier never signed for', done: Boolean(tampered) },
    { title: 'Watch it get blocked', done: status !== undefined && SCREENED.includes(status) },
    { title: 'Supplier signs a legitimate change', done: Boolean(supplier && tampered?.beneficiary && supplier.payoutDestination === tampered.beneficiary) },
    { title: `Approve with ${approveWith}`, done: status === 'APPROVED' || status === 'SETTLED' },
    { title: 'Pay the now-valid invoice', done: status === 'SETTLED' },
  ];
  return { steps, tampered };
}

/** Where the demo stands, read only from the API so a reload mid-way is still right. */
export function useDemoScript() {
  const run = useDemoRun(), invoices = useInvoices(), suppliers = useSuppliers(), audit = useAudit();
  const signer = useSigner();
  const script = run.data && invoices.data && suppliers.data
    ? stepsFor(run.data, invoices.data.items, suppliers.data.items, audit.data?.entries, signer.key) : null;
  const runError = run.error, invoicesError = invoices.error, suppliersError = suppliers.error;
  return {
    run: run.data, script,
    error: runError ?? invoicesError ?? suppliersError,
    retry: () => { void run.refetch(); void invoices.refetch(); void suppliers.refetch(); },
  };
}
