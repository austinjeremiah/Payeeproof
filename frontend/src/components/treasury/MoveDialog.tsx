'use client';
import { useRef, useState, type FormEvent } from 'react';
import { Button, Dialog, ErrorState, Field, INPUT, toast, TxLink } from '@/components/ui';
import { useTreasurySupply, useTreasuryWithdraw } from '@/hooks/mutations';
import { formatAmount, parseAmount } from '@/lib/format';
import { T } from '@/lib/theme';
import { plainAmount } from './amount';

export type MoveKind = 'supply' | 'withdraw';
const COPY = {
  supply: { title: 'Supply to Blend', submit: 'Supply', done: 'Supplied to Blend', available: 'Available to supply' },
  withdraw: { title: 'Withdraw from Blend', submit: 'Withdraw', done: 'Withdrawn from Blend', available: 'Available to withdraw' },
} as const;

function problem(text: string, minor: string | null, available: bigint) {
  if (!text.trim()) return 'Enter an amount.';
  if (minor === null) return 'Enter an amount like 100.00, with up to 7 decimals.';
  if (BigInt(minor) <= 0n) return 'Enter an amount above zero.';
  if (BigInt(minor) > available) return 'That is more than the available balance.';
  return null;
}

export function MoveDialog({ kind, available, currency, onClose }: { kind: MoveKind; available: string; currency: string; onClose: () => void }) {
  const supply = useTreasurySupply(), withdraw = useTreasuryWithdraw();
  const m = kind === 'supply' ? supply : withdraw;
  const [text, setText] = useState('');
  const sending = useRef(false);
  const copy = COPY[kind], minor = parseAmount(text), issue = problem(text, minor, BigInt(available));
  // Closing mid-flight would lose the result, so the dialog waits for it.
  const close = () => { if (!sending.current) onClose(); };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (issue || !minor || sending.current) return;
    sending.current = true;
    try {
      const { txHash, amountMinor = minor } = await m.mutateAsync(minor);
      toast(copy.done, { body: <>{formatAmount(amountMinor)} {currency} · <TxLink hash={txHash} /></> });
      onClose();
    } catch { /* shown in the dialog through m.error */ } finally { sending.current = false; }
  }

  return (
    <Dialog title={copy.title} onClose={close} foot={<>
      <Button kind="ghost" onClick={close} disabledReason={m.isPending ? 'Waiting for Stellar.' : null}>Cancel</Button>
      <Button type="submit" form="move-form" busy={m.isPending ? 'Submitting to Stellar…' : null} disabledReason={issue}>{copy.submit}</Button>
    </>}>
      <form id="move-form" onSubmit={submit} noValidate>
        <Field id="move-amount" label={`Amount (${currency})`} error={text.trim() ? issue : null}
          help={<>{copy.available}: <strong style={{ fontVariantNumeric: 'tabular-nums', color: T.ink }}>{formatAmount(available)}</strong> {currency}</>}>
          <div style={{ display: 'flex', gap: 10 }}>
            <input id="move-amount" data-autofocus inputMode="decimal" autoComplete="off" placeholder="0.00" value={text}
              disabled={m.isPending} aria-invalid={Boolean(text.trim() && issue)} onChange={(e) => setText(e.target.value)}
              style={{ ...INPUT, flex: 1, minWidth: 0, fontVariantNumeric: 'tabular-nums' }} />
            <Button kind="ghost" style={{ minHeight: 46 }} disabledReason={m.isPending ? 'Waiting for Stellar.' : null} onClick={() => setText(plainAmount(available))}>Max</Button>
          </div>
        </Field>
      </form>
      {m.error && <ErrorState error={m.error} />}
    </Dialog>
  );
}
