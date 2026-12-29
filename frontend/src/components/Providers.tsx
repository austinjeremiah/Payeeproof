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
  useEffect(() => { if (env.apiMock) void import('@/mocks/browser').then((m) => m.startMocks()).then(() => setReady(true)); }, []);
  return <QueryClientProvider client={qc}>{ready ? children : <div />}<Toaster /></QueryClientProvider>;
}
