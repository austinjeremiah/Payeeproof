'use client';
import { useCallback, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, post } from '@/lib/api';
import { useWalletStore, wallet } from '@/lib/wallet';
import { keys } from './queries';
import { useSigner, type Signer } from './signer';
import type {
  ApproveResult, AutopilotBody, AutopilotPolicy, CctpBurnBody, CctpBurnResult, CctpStatus, CctpTrustline, CopilotAnswer, CreateSupplierBody, DemoRun, PayMode, PayResult, PendingChange, PreparedInvocation, ScreenResult, Supplier, UploadResult,
} from '@/types/api';

const FIXED = ['config', 'agent', 'demo'];
/** Any write can touch lists, the audit trail and reconciliation, so refresh everything but what no write changes. */
export function useRefreshAll() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ predicate: (q) => !FIXED.includes(String(q.queryKey[0])) }), [qc]);
}
function useWrite<V, R>(fn: (v: V) => Promise<R>) {
  const refresh = useRefreshAll();
  return useMutation<R, ApiError, V>({ mutationFn: fn, onSettled: () => { void refresh(); } });
}

export const useCreateSupplier = () => useWrite((b: CreateSupplierBody) => post<Supplier & { txHash?: string }>('/suppliers', b));
const supplierWrite = (action: string) => (id: string) => post<Supplier & { txHash: string }>(`/suppliers/${id}/${action}`);
export const useSuspendSupplier = () => useWrite(supplierWrite('suspend'));
export const useReactivateSupplier = () => useWrite(supplierWrite('reactivate'));
/** Generates a demo ML-DSA-65 key on the server and registers the supplier on-chain with it. */
export const useAddSupplierKey = () => useWrite(supplierWrite('keys'));
/** Supplier side. With no signature the backend signs with the demo ML-DSA-65 seed. */
export const useRequestChange = () => useWrite((v: { supplierId: string; newDestination: string; nonce: number; signature?: string }) =>
  post<{ pending: PendingChange; txHash: string }>(`/suppliers/${v.supplierId}/destination-change`, {
    newDestination: v.newDestination, nonce: v.nonce, ...(v.signature ? { signature: v.signature } : {}),
  }));

export const useUploadInvoice = () => useWrite((v: { file: File; supplierId?: string }) => {
  const f = new FormData();
  if (v.supplierId) f.append('supplierId', v.supplierId); // fields before the file: the server reads the file first
  f.append('file', v.file, v.file.name);
  return api<UploadResult>('/invoices', { method: 'POST', body: f });
});
export const useScreenInvoice = () => useWrite((id: string) => post<ScreenResult>(`/invoices/${id}/screen`));

/**
 * Grant or revoke autopilot's authority over one supplier. This is the only
 * place a human hands it the power to spend; everything downstream can only
 * narrow what this allows.
 */
export const useSetAutopilot = () =>
  useWrite((v: { supplierId: string } & AutopilotBody) => {
    const { supplierId, ...body } = v;
    return post<AutopilotPolicy>(`/suppliers/${supplierId}/autopilot`, body);
  });

/**
 * Ask the copilot. Not a useWrite: it changes nothing, so refreshing every
 * query after each question would be a lie about what asking does.
 */
export const useAskCopilot = () =>
  useMutation<CopilotAnswer, ApiError, { question: string; history?: Array<{ role: 'user' | 'assistant'; content: string }> }>({
    mutationFn: (v) => post<CopilotAnswer>('/copilot/ask', v),
  });

export const useTreasurySupply = () => useWrite((amountMinor: string) => post<{ txHash: string; amountMinor?: string }>('/treasury/supply', { amountMinor }));
export const useTreasuryWithdraw = () => useWrite((amountMinor: string) => post<{ txHash: string; amountMinor?: string }>('/treasury/withdraw', { amountMinor }));
/** Start the round trip: burn on an EVM testnet, addressed to a Stellar account. */
export const useCctpBurn = () => useWrite((v: CctpBurnBody) => post<CctpBurnResult>('/treasury/cctp/burn', v));
/** One-off: let the buyer hold Circle's USDC, which is not the test USDC invoices use. */
export const useCctpTrustline = () => useWrite(() => post<CctpTrustline>('/treasury/cctp/trustline'));

export const useCctpCheck = () => useMutation<CctpStatus, ApiError, string>({ mutationFn: (hash) => api(`/treasury/cctp/${encodeURIComponent(hash)}`) });
export const useCctpMint = () => useWrite((v: { message: string; attestation: string }) => post<{ txHash: string }>('/treasury/cctp/mint', v));

/** Starts a new demo run. Nothing is deleted on a live backend: the new run has files and an invoice number that were never used. */
export function useResetDemo() {
  const qc = useQueryClient(), refresh = useRefreshAll();
  return useMutation<DemoRun, ApiError>({ mutationFn: async () => {
    const run = await post<DemoRun>('/demo/reset');
    qc.setQueryData(keys.demo, run);
    await refresh(); // the steps are read from these lists, so do not offer one before they are current
    return run;
  } });
}

export type SigningPhase = 'preparing' | 'signing' | 'submitting';

/** Prepare → sign → submit (BACKEND-B §B8). A server that signs for us (B8.4) has no `/prepare` routes, so there it goes straight to submit. */
export async function signedPost<R>(path: string, body: object, signer: Signer['mode'], onPhase: (p: SigningPhase) => void): Promise<R> {
  const smartAccount = useWalletStore.getState().address;
  if (!smartAccount) throw new ApiError('WALLET', 'No wallet connected');
  let prepared: PreparedInvocation | null = null;
  if (signer === 'passkey') {
    onPhase('preparing');
    try { prepared = await post<PreparedInvocation>(`${path}/prepare`, { ...body, smartAccount }); }
    catch (e) { if (!(e instanceof ApiError && e.code === 'ROUTE_NOT_FOUND')) throw e; }
  }
  let auth = {};
  if (prepared) {
    let signedAuthEntries = prepared.authEntries;
    if (signedAuthEntries.length) {
      onPhase('signing');
      try { signedAuthEntries = await wallet.sign(signedAuthEntries); }
      catch (e) { throw new ApiError('WALLET', String(e)); }
    }
    auth = { txXdr: prepared.txXdr, signedAuthEntries, authEntryXdr: signedAuthEntries[0] };
  }
  onPhase('submitting');
  return post<R>(path, { ...body, smartAccount, ...auth });
}

/**
 * Every action the buyer signs. `phase` is null when idle; show `label` on the button while it runs.
 * Errors reject with ApiError: keep the dialog open and render copyFor(error).
 */
export function useSignedActions() {
  const [phase, setPhase] = useState<SigningPhase | null>(null);
  const refresh = useRefreshAll();
  const { waiting, mode } = useSigner();
  const run = useCallback(async <R,>(path: string, body: object = {}): Promise<R> => {
    try { return await signedPost<R>(path, body, mode, setPhase); }
    finally { setPhase(null); void refresh(); }
  }, [refresh, mode]);
  return {
    phase, busy: phase !== null, label: phase === 'signing' ? waiting : phase === 'submitting' ? 'Submitting to Stellar…' : 'Preparing…',
    approveInvoice: (id: string, confirmText?: string) => run<ApproveResult>(`/invoices/${id}/approve`, confirmText ? { confirmText } : {}),
    payInvoice: (id: string, mode: PayMode) => run<PayResult>(`/invoices/${id}/pay`, { mode }),
    approveChange: (supplierId: string) => run<{ destination: string; txHash: string }>(`/suppliers/${supplierId}/destination-change/approve`),
  };
}
export { keys };
