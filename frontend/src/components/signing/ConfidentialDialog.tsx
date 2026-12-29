'use client';
import { useEffect, useRef, useState } from 'react';
import { Button, DefList, Dialog, ErrorState, Icon, Mono, TxLink, toast } from '@/components/ui';
import { useSignedActions, type SigningPhase } from '@/hooks/mutations';
import { useWallet } from '@/hooks/wallet';
import { formatAmount, shortAddr } from '@/lib/format';
import { T } from '@/lib/theme';
import type { Invoice } from '@/types/api';
import { DisclosurePanel } from './DisclosurePanel';
import { useKeepFocus } from './useKeepFocus';

const STEPS = ['Confidential account registered', 'Balance deposited and merged', 'Generating zero-knowledge proof…', 'Submitting transfer'];
const PROOF = 2;
type Mark = 'done' | 'now' | 'open';
/** How many steps are finished, and which one is working, at each signing phase. The backend proves inside `prepare`. */
const AT: Record<SigningPhase, { done: number; now: number | null }> = {
  preparing: { done: 2, now: PROOF }, signing: { done: 3, now: null }, submitting: { done: 3, now: 3 },
};
const HINT = { color: T.mute, fontSize: 13.5 } as const;

/** Pay an APPROVED invoice with the amount hidden on-chain. */
export function ConfidentialDialog({ invoice, onClose, onDone }: { invoice: Invoice; onClose: () => void; onDone?: () => void }) {
  const actions = useSignedActions();
  const wallet = useWallet();
  const [running, setRunning] = useState(false);
  const [paid, setPaid] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const lock = useRef(false);
  const { phase } = actions;
  const secs = useElapsed(phase === 'preparing');
  useKeepFocus(running);

  async function pay() {
    if (lock.current) return;
    lock.current = true;
    setRunning(true);
    setError(null);
    try {
      const result = await actions.payInvoice(invoice.invoiceId, 'confidential');
      setPaid(true);
      toast('Paid confidentially', { body: <TxLink hash={result.txHash} /> });
      onDone?.();
      onClose();
    } catch (e) {
      setError(e);
    } finally {
      lock.current = false;
      setRunning(false);
    }
  }

  const at = paid ? { done: STEPS.length, now: null } : phase ? AT[phase] : { done: 0, now: null };
  const mark = (i: number): Mark => (i === at.now ? 'now' : i < at.done ? 'done' : 'open');

  return (
    <Dialog title="Pay confidentially" onClose={onClose} locked={Boolean(running)} foot={<>
      <Button kind="ghost" onClick={onClose} disabledReason={running ? 'The payment is in progress' : null}>Cancel</Button>
      <Button busy={phase === 'signing' || phase === 'submitting' ? actions.label : null}
        disabledReason={running ? 'Generating the proof' : wallet.reason} onClick={() => void pay()}>Pay confidentially</Button>
    </>}>
      <DefList rows={[
        ['Amount', <span key="a"><strong>{formatAmount(invoice.amountMinor)}</strong> {invoice.currency ?? 'USDC'} <span style={HINT}>will be hidden on-chain</span></span>],
        ['To', <span key="t"><Mono>{shortAddr(invoice.beneficiary)}</Mono> <span style={HINT}>will be visible on-chain</span></span>],
      ]} />
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {STEPS.map((label, i) => (
          <li key={label} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 36, color: mark(i) === 'open' ? T.mute : T.ink }}>
            <Marker mark={mark(i)} />
            <span style={{ flex: 1 }}>{label}</span>
            {i === PROOF && mark(i) === 'now' && <Mono color={T.mute}>{secs}s</Mono>}
          </li>
        ))}
      </ul>
      <DisclosurePanel />
      {error ? <ErrorState error={error} /> : null}
    </Dialog>
  );
}

function Marker({ mark }: { mark: Mark }) {
  if (mark === 'open') return <span role="img" aria-label="Waiting" style={{ width: 13, height: 13, margin: '0 2px', boxSizing: 'border-box', border: `1.5px solid ${T.faint}`, borderRadius: '50%' }} />;
  return (
    <span role="img" aria-label={mark === 'done' ? 'Done' : 'In progress'} style={{ color: T.ink, display: 'flex' }}>
      {mark === 'done' ? <Icon name="check" size={17} /> : <span className="spin" style={{ display: 'flex' }}><Icon name="refresh" size={17} /></span>}
    </span>
  );
}

/** Whole seconds since `active` last became true. A moving number reads as working, not hung. */
function useElapsed(active: boolean) {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    if (!active) return;
    const start = Date.now();
    setSecs(0);
    const t = setInterval(() => setSecs(Math.floor((Date.now() - start) / 1000)), 250);
    return () => clearInterval(t);
  }, [active]);
  return secs;
}
