'use client';
import { useEffect } from 'react';
import { env } from '@/lib/env';

/**
 * Remove a mock service worker left behind by an earlier session.
 *
 * The demo-without-a-backend mode installs one. Switching that mode off stops
 * it being started and does nothing about the copy already registered in
 * somebody's browser, which goes on answering for a build that no longer
 * exists. The page then dies with a client-side exception naming neither
 * mocks nor workers, and it reads as a broken deploy.
 *
 * This sits in the root layout rather than beside the query client, because
 * the page most likely to be opened on a strange machine is the landing page,
 * and the landing page mounts no providers at all. The browser holding the
 * stale worker is exactly the one that cannot tell you it has one.
 */
export function ServiceWorkerReset() {
  useEffect(() => {
    if (env.apiMock) return;
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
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
  }, []);
  return null;
}
