'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, ErrorState, Sheet, Skeleton, toast } from '@/components/ui';
import { fetchSample } from '@/components/invoices/sample';
import { useCreateSupplier, useResetDemo, useUploadInvoice } from '@/hooks/mutations';
import { useWallet } from '@/hooks/wallet';
import { T } from '@/lib/theme';
import { StepItem } from './StepItem';
import { STEP_COUNT, useDemoScript } from './useDemoScript';

/** Guards async work: one action at a time, and nothing happens on screen after the drawer is closed. */
function useAction() {
  const [busy, setBusy] = useState<'step' | 'reset' | null>(null);
  const [error, setError] = useState<unknown>(null);
  const alive = useRef(true), running = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function act(kind: 'step' | 'reset', fn: (open: () => boolean) => Promise<void>) {
    if (running.current) return;
    running.current = true; setBusy(kind); setError(null);
    try { await fn(() => alive.current); }
    catch (e) { if (alive.current) setError(e); }
    finally { running.current = false; if (alive.current) setBusy(null); }
  }
  return { busy, error, act };
}

export function DemoDrawer({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { run: demo, script, error: loadError, retry } = useDemoScript();
  const create = useCreateSupplier(), upload = useUploadInvoice(), restart = useResetDemo();
  const wallet = useWallet();
  const { busy, error, act } = useAction();
  const current = script ? script.steps.findIndex((s) => !s.done) : -1;
  const finished = script && current === -1;

  const go = (path: string) => { onClose(); router.push(path); };

  const run = () => act('step', async (open) => {
    if (!demo) return;
    if (current === 0) {
      await create.mutateAsync({ ...demo.supplier, generateKey: true });
      toast('Supplier registered');
      return;
    }
    if (current === 1 || current === 2) {
      const file = await fetchSample(current === 1 ? demo.cleanFile : demo.tamperedFile);
      const r = await upload.mutateAsync({ file });
      if (open()) go(`/invoices/${r.invoiceId}`);
      return;
    }
    if (!script?.tampered) return;
    const query = current === 4 ? '?resolve=1' : current === 5 ? '?approve=1' : '';
    go(`/invoices/${script.tampered.invoiceId}${query}`);
  });

  const reset = () => act('reset', async (open) => {
    const next = await restart.mutateAsync();
    if (open()) router.push('/overview');
    toast('Demo reset', { body: `Invoice ${next.invoiceNumber} is ready to upload.` });
  });

  return (
    <Sheet title="Guided demo" onClose={onClose} width={420}
      foot={
        <div style={{ marginTop: 'auto', borderTop: `1px solid ${T.line}`, paddingTop: 14 }}>
          <Button kind="danger" busy={busy === 'reset' ? 'Resetting…' : null} disabledReason={busy === 'step' ? 'A step is running' : null} onClick={() => void reset()}>Reset demo</Button>
        </div>
      }>
      <p style={{ margin: '-8px 0 0', color: T.mute }}>One invoice. One attack. One prevented payment.</p>
      {loadError && <ErrorState error={loadError} onRetry={retry} />}
      {!script && !loadError && <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>{Array.from({ length: STEP_COUNT }, (_, i) => <Skeleton key={i} height={26} />)}</div>}
      {script && (
        <ol style={{ listStyle: 'none', margin: '0 -12px', padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {script.steps.map((s, i) => (
            <StepItem key={s.title} n={i + 1} step={s} state={s.done ? 'done' : i === current ? 'now' : 'next'}>
              {i === current && (
                <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <Button style={{ width: '100%', minHeight: 44 }} busy={busy === 'step' ? (i === 0 ? 'Registering on Stellar…' : 'Working…') : null}
                    disabledReason={i >= 5 ? wallet.reason : busy === 'reset' ? 'The demo is resetting' : null} onClick={() => void run()}>Run step {i + 1}</Button>
                  {i >= 5 && wallet.reason && <span style={{ fontSize: 13, color: T.mute }}>{wallet.reason}. Close this panel and use the button at the top.</span>}
                </div>
              )}
            </StepItem>
          ))}
        </ol>
      )}
      {finished && <p role="status" style={{ margin: 0, color: T.greenText }}>All seven steps are done. The attack was stopped and the real payment settled.</p>}
      {error !== null && <ErrorState error={error} />}
    </Sheet>
  );
}
