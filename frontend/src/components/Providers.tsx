'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { env } from '@/lib/env';
import { ApiError } from '@/lib/api';
import { useWalletStore } from '@/lib/wallet';
import { Toaster } from './ui/Toast';

/** Wraps the app routes: query cache, wallet restore, toasts, and (only when enabled) the mock API. */
export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: {
    staleTime: 1000, refetchOnWindowFocus: false,
    // A 4xx will not fix itself; only retry the network and the server.
    retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status !== undefined && e.status < 500),
  } } }));
  const [ready, setReady] = useState(!env.apiMock);
  const restore = useWalletStore((s) => s.restore);
  useEffect(() => { void restore(); }, [restore]);
  useEffect(() => {
    if (env.apiMock) {
      void import('@/mocks/browser').then((m) => m.startMocks()).then(() => setReady(true));
      return;
    }
    // Turning the mock API off does not remove the service worker it
    // installed. The browser keeps serving from it, against a build it has
    // never seen, and the page dies with a client-side exception that says
    // nothing about a worker. Somebody then loses an afternoon to what looks
    // like a broken deploy, which is why this runs whether or not the mock
    // was ever switched on here.
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .then((removed) => {
          if (removed.some(Boolean)) {
            console.info('[payeeproof] removed a stale mock service worker; reloading');
            window.location.reload();
          }
        })
        .catch(() => {});
    }
  }, []);
  return <QueryClientProvider client={qc}>{ready ? children : <div />}<Toaster /></QueryClientProvider>;
}
