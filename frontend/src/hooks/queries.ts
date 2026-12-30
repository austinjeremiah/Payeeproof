'use client';
import { useEffect, useState } from 'react';
import { queryOptions, useQuery, type UseQueryOptions } from '@tanstack/react-query';
import { api, ApiError, qs } from '@/lib/api';
import { useLive } from '@/lib/query-context';
import type {
  AgentCatalog, AuditEntry, AutopilotPolicy, Config, DemoRun, Health, Invoice, InvoiceDetail, InvoiceStatus, Paged, Reconciliation, Supplier, SupplierStatus, Treasury,
} from '@/types/api';

/** Query keys live here so mutations, screens and the landing preview cannot drift apart. */
export const keys = {
  health: ['health'] as const, config: ['config'] as const,
  suppliers: ['suppliers'] as const, supplier: (id: string) => ['supplier', id] as const,
  invoices: ['invoices'] as const, invoice: (id: string) => ['invoice', id] as const,
  audit: (invoiceId?: string) => ['audit', invoiceId ?? 'all'] as const,
  reconciliation: (from?: string, to?: string) => ['reconciliation', from ?? '', to ?? ''] as const,
  treasury: ['treasury'] as const, agentCatalog: ['agent', 'catalog'] as const, demo: ['demo'] as const,
  autopilot: (supplierId: string) => ['autopilot', supplierId] as const,
};

function useApiQuery<T>(o: UseQueryOptions<T, ApiError, T, readonly unknown[]>) {
  const live = useLive();
  const { data, error, isFetching, isPending, refetch } = useQuery<T, ApiError, T, readonly unknown[]>({ ...o, enabled: live && (o.enabled ?? true) });
  // With no data, a poll puts the query back to "pending", which would flip the error message to
  // skeletons every few seconds during an outage. Hold the last error until data arrives.
  const [held, setHeld] = useState<ApiError | null>(null);
  const has = data !== undefined;
  useEffect(() => { if (has) setHeld(null); else if (error) setHeld(error); }, [has, error]);
  const shown = error ?? (has ? null : held);
  return { data, error: shown, isError: shown !== null, isPending: isPending && !shown, isFetching, refetch };
}

/** Read every page. Stops when the total is reached, a page is empty, or a page repeats (backend ignores `page`). */
async function allPages<T>(path: string, id: (x: T) => string): Promise<Paged<T>> {
  const seen = new Map<string, T>();
  let total = 0;
  for (let page = 1; page <= 50; page++) {
    const r = await api<Paged<T>>(`${path}${qs({ page })}`);
    total = r.total;
    const before = seen.size;
    r.items.forEach((x) => seen.set(id(x), x));
    if (seen.size === before || seen.size >= total) break;
  }
  return { items: [...seen.values()], total };
}

export const useHealth = () => useApiQuery<Health>({ queryKey: keys.health, queryFn: () => api('/health'), refetchInterval: 15_000, retry: false });
export const useConfig = () => useApiQuery<Config>({ queryKey: keys.config, queryFn: () => api('/config'), staleTime: Infinity });

export const useSuppliers = () => useApiQuery<Paged<Supplier>>({ queryKey: keys.suppliers, queryFn: () => allPages<Supplier>('/suppliers', (s) => s.supplierId) });
export const useSupplier = (id: string | null | undefined) =>
  useApiQuery<Supplier>({ queryKey: keys.supplier(id ?? ''), queryFn: () => api(`/suppliers/${id}`), enabled: Boolean(id) });

export const useInvoices = () =>
  useApiQuery<Paged<Invoice>>({ queryKey: keys.invoices, queryFn: () => allPages<Invoice>('/invoices', (i) => i.invoiceId), refetchInterval: 4000 });

export const IN_FLIGHT: InvoiceStatus[] = ['UPLOADED', 'EXTRACTED'];

/**
 * Is something still going to happen to this invoice on its own?
 *
 * UPLOADED and EXTRACTED were the whole answer until autopilot existed,
 * because VERIFIED meant "waiting for a human" and a page could stop there.
 * Autopilot made VERIFIED a moment rather than a resting place: it approves
 * and settles seconds later, and a page that stopped polling at VERIFIED sat
 * showing an Approve button for a payment that had already gone through.
 */
const stillMoving = (i: InvoiceDetail) => {
  if (IN_FLIGHT.includes(i.status)) return true;
  // Screened, and autopilot has not yet said whether it will act.
  if (i.status === 'VERIFIED' && !i.autopilot) return true;
  // Autopilot decided to pay: approval and settlement follow by themselves.
  return i.autopilot?.outcome === 'PAY' && i.status !== 'SETTLED';
};

export const useInvoice = (id: string) =>
  useApiQuery<InvoiceDetail>({
    queryKey: keys.invoice(id), queryFn: () => api(`/invoices/${id}`),
    // Poll while the pipeline runs so fields appear one by one, then stop.
    refetchInterval: (q) => (q.state.data && stillMoving(q.state.data) ? 800 : false),
  });

/** `fast` keeps the invoice timeline moving while its pipeline runs. */
export const useAudit = (invoiceId?: string, fast = false) =>
  useApiQuery<{ entries: AuditEntry[] }>({
    queryKey: keys.audit(invoiceId), queryFn: () => api(`/audit${qs({ invoiceId })}`), refetchInterval: fast ? 1500 : 10_000,
  });

export const useReconciliation = (from?: string, to?: string) =>
  useApiQuery<Reconciliation>({ queryKey: keys.reconciliation(from, to), queryFn: () => api(`/reconciliation${qs({ from, to })}`), refetchInterval: 10_000 });
export const useTreasury = () => useApiQuery<Treasury>({ queryKey: keys.treasury, queryFn: () => api('/treasury'), refetchInterval: 15_000 });
export const useAgentCatalog = () => useApiQuery<AgentCatalog>({ queryKey: keys.agentCatalog, queryFn: () => api('/agent/catalog'), staleTime: Infinity });

/** The guided demo's current run. A reset starts a new one. */
export const demoQuery = queryOptions<DemoRun, ApiError>({ queryKey: keys.demo, queryFn: () => api('/demo') });
export const useDemoRun = () => useApiQuery<DemoRun>({ queryKey: keys.demo, queryFn: () => api('/demo') });

/**
 * The mandate for one supplier, and what it has decided lately. Polled, so a
 * decision made by the worker a second ago shows up without a reload — the
 * point of the page is watching it happen.
 */
export const useAutopilot = (supplierId: string | null | undefined) =>
  useApiQuery<AutopilotPolicy>({
    queryKey: keys.autopilot(supplierId ?? ''),
    queryFn: () => api(`/suppliers/${supplierId}/autopilot`),
    enabled: Boolean(supplierId), refetchInterval: 5000,
  });

/** One hour, the contract default, until /config has loaded. */
export const useCooldownSecs = () => useConfig().data?.policy.cooldownSecs ?? 3600;

export function withinCooldown(s: Pick<Supplier, 'lastChangeAt'> | null | undefined, cooldownSecs: number, now = Date.now()) {
  return Boolean(s?.lastChangeAt) && now - new Date(s!.lastChangeAt!).getTime() < cooldownSecs * 1000;
}
export type { SupplierStatus };
