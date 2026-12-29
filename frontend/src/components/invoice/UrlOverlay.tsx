'use client';
import { useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { InvoiceStatus } from '@/types/api';

/**
 * `?resolve=1` and `?approve=1` let the guided demo open an overlay. Each waits for the status that
 * allows it, then leaves the URL so it opens once. Needs a Suspense boundary (useSearchParams).
 */
export function UrlOverlay({ status, onOpen }: { status: InvoiceStatus; onOpen: (overlay: 'resolve' | 'approve') => void }) {
  const params = useSearchParams(), router = useRouter(), path = usePathname();
  useEffect(() => {
    const want = status === 'BLOCKED' ? 'resolve' : status === 'VERIFIED' ? 'approve' : null;
    if (!want || params.get(want) !== '1') return;
    const rest = new URLSearchParams(params);
    rest.delete(want);
    onOpen(want);
    router.replace(rest.size ? `${path}?${rest}` : path, { scroll: false });
  }, [status, params, path, router, onOpen]);
  return null;
}
