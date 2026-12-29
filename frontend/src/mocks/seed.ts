import type { QueryClient } from '@tanstack/react-query';
import config from '@data/config.json';
import health from '@data/health.json';
import { keys } from '@/hooks/queries';
import { createState, MockDb } from './db';

/** Fill a query cache with the placeholder data so screens can render with no API (the landing preview). */
export function seedQueries(qc: QueryClient) {
  const db = new MockDb(createState('default')), invoices = db.invoices(), suppliers = db.suppliers();
  qc.setQueryData(keys.config, config); qc.setQueryData(keys.health, health);
  qc.setQueryData(keys.suppliers, { items: suppliers, total: suppliers.length });
  suppliers.forEach((s) => qc.setQueryData(keys.supplier(s.supplierId), s));
  qc.setQueryData(keys.invoices, { items: invoices, total: invoices.length });
  invoices.forEach((i) => { qc.setQueryData(keys.invoice(i.invoiceId), db.invoice(i.invoiceId)); qc.setQueryData(keys.audit(i.invoiceId), { entries: db.audit(i.invoiceId) }); });
  qc.setQueryData(keys.audit(), { entries: db.audit() });
  qc.setQueryData(keys.reconciliation(), db.reconciliation()); qc.setQueryData(keys.treasury, db.treasury());
  return { blockedId: invoices.find((i) => i.status === 'BLOCKED')!.invoiceId, supplierId: suppliers[0].supplierId };
}
