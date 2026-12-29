'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from '@/components/ui';
import { useUploadInvoice } from '@/hooks/mutations';

/** Upload a file, then go to the invoice so the pipeline can be watched. Does nothing more if the caller closed. */
export function useUploadAndOpen(beforeOpen?: () => void) {
  const upload = useUploadInvoice();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const alive = useRef(true), running = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  /** `file` may be a promise so that fetching a sample shares the busy state and the error. */
  async function run(file: File | Promise<File>, supplierId?: string) {
    if (running.current) return;
    running.current = true; setBusy(true); setError(null);
    try {
      const r = await upload.mutateAsync({ file: await file, supplierId });
      if (!alive.current) return;
      toast('Invoice uploaded', r.duplicateOf ? { body: 'This document was uploaded before.' } : {});
      beforeOpen?.();
      router.push(`/invoices/${r.invoiceId}`);
    } catch (e) { if (alive.current) setError(e); }
    finally { running.current = false; if (alive.current) setBusy(false); }
  }
  return { run, busy, error, clearError: () => setError(null) };
}
