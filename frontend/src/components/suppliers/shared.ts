import type { Supplier } from '@/types/api';

/** Why the payout address cannot be changed, or null when it can. */
export function changeBlockedReason(s: Supplier): string | null {
  if (s.status === 'SUSPENDED') return 'This supplier is suspended.';
  if (!s.mldsaPublicKey) return 'No ML-DSA-65 key on file, so an address change cannot be verified.';
  return null;
}

/** Why the supplier cannot be suspended, or null when it can. */
export const suspendBlockedReason = (s: Supplier) => (s.onChain ? null : 'Not registered on-chain yet.');

/** Edit the query string without a navigation; `useSearchParams` stays in step. A null or empty value removes the key. */
export function setParams(changes: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(changes)) {
    if (v) url.searchParams.set(k, v); else url.searchParams.delete(k);
  }
  window.history.replaceState(null, '', url);
}
