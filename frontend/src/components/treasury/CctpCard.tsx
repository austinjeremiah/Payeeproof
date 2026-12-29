'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, Card, ErrorState, Icon, INPUT, toast, TxLink, type IconName } from '@/components/ui';
import { useCctpCheck, useCctpMint } from '@/hooks/mutations';
import { formatAmount } from '@/lib/format';
import { T } from '@/lib/theme';
import type { CctpStatus } from '@/types/api';

const HASH = /^(0x)?[0-9a-fA-F]{64}$/;
const POLL_MS = 5000;

const Row = ({ icon, color, spin, children }: { icon: IconName; color: string; spin?: boolean; children: string }) => (
  <>
    <span className={spin ? 'spin' : undefined} style={{ color, display: 'flex' }}><Icon name={icon} size={18} /></span>
    <span style={icon === 'info' ? { color: T.mute } : undefined}>{children}</span>
  </>
);

/** Checks the hash, then keeps checking while Circle is still confirming. */
function useAttestation() {
  const { mutateAsync } = useCctpCheck();
  const [watch, setWatch] = useState<{ hash: string } | null>(null);
  const [status, setStatus] = useState<CctpStatus | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!watch) return;
    let alive = true, timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const next = await mutateAsync(watch.hash);
        if (!alive) return;
        setStatus(next);
        if (next.state === 'pending') timer = setTimeout(tick, POLL_MS);
      } catch (e) { if (alive) setError(e); }
    };
    void tick();
    return () => { alive = false; clearTimeout(timer); };
  }, [watch, mutateAsync]);

  const start = (hash: string | null) => { setStatus(null); setError(null); setWatch(hash ? { hash } : null); };
  return { status, error, checking: Boolean(watch) && !status && !error, start };
}

export function CctpCard() {
  const { status, error, checking, start } = useAttestation();
  const mint = useCctpMint();
  const [hash, setHash] = useState('');
  const [invalid, setInvalid] = useState(false);
  const complete = status?.state === 'complete', missing = status?.state === 'not_found';
  const ready = complete && status.message && status.attestation ? { message: status.message, attestation: status.attestation } : null;
  const amount = status?.amountMinor ? ` ${formatAmount(status.amountMinor)} USDC` : '';

  const edit = (value: string) => { setHash(value); setInvalid(false); start(null); mint.reset(); };
  const check = (e: FormEvent) => {
    e.preventDefault();
    const value = hash.trim();
    if (!HASH.test(value)) { setInvalid(true); return; }
    mint.reset();
    start(value);
  };
  const submit = () => {
    if (!ready || mint.isPending) return;
    mint.mutate(ready, {
      onSuccess: ({ txHash }) => {
        toast('Minted on Stellar', { body: <>{amount.trim()}{amount && ' · '}<TxLink hash={txHash} /></> });
        setHash(''); start(null);
      },
    });
  };

  return (
    <Card title="Cross-chain inbound (CCTP)" order={3} style={{ flex: '1 1 440px' }} foot={<>
      <span />
      <Button onClick={submit} busy={mint.isPending ? 'Submitting to Stellar…' : null}
        disabledReason={ready ? null : complete ? 'The attestation is incomplete.' : missing ? 'Circle has no record of this burn yet.' : status ? 'Waiting for the attestation.' : 'Check a transaction first.'}>
        Mint on Stellar
      </Button>
    </>}>
      <form onSubmit={check} noValidate>
        <label htmlFor="cctp-src" style={{ display: 'block', fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Source transaction hash</label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <input id="cctp-src" value={hash} onChange={(e) => edit(e.target.value)} placeholder="0x… burn transaction on the source chain"
            autoComplete="off" spellCheck={false} disabled={mint.isPending} aria-invalid={invalid} aria-describedby="cctp-status"
            style={{ ...INPUT, flex: '1 1 200px', width: 'auto', minWidth: 0, fontFamily: T.mono, fontSize: 13 }} />
          <Button type="submit" style={{ minHeight: 44 }} busy={checking ? 'Checking…' : null} disabledReason={hash.trim() ? null : 'Paste a transaction hash first.'}>Check</Button>
        </div>
      </form>
      <div id="cctp-status" role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 64 }}>
        {invalid ? <span style={{ color: T.redText }}>Enter a transaction hash: 64 hex characters, with or without 0x.</span>
          : complete ? <Row icon="check" color={T.greenText}>{`Attestation complete. Ready to mint${amount}.`}</Row>
          : missing ? <Row icon="info" color={T.mute}>Circle has no record of this burn yet. Check the hash, or try again in a minute.</Row>
          : status ? <Row icon="refresh" color={T.amberText} spin={!error}>Attestation pending. Circle is confirming the burn.</Row>
          : checking ? <Row icon="refresh" color={T.mute} spin>Checking with Circle…</Row>
          : <Row icon="info" color={T.mute}>Check a burn transaction to see its attestation.</Row>}
      </div>
      {Boolean(error || mint.error) && (
        <div style={{ marginBottom: 14 }}>
          <ErrorState error={mint.error ?? error} onRetry={mint.error ? undefined : () => start(hash.trim())} />
        </div>
      )}
      <p style={{ margin: 0, paddingTop: 14, borderTop: `1px solid ${T.line}`, display: 'flex', gap: 10, fontSize: 14, color: T.soft, textWrap: 'pretty' }}>
        <span style={{ marginTop: 3, color: T.ink, display: 'flex' }}><Icon name="info" /></span>
        <span>CCTP routes to Stellar through the CctpForwarder contract. The mint recipient and destination caller must both be the forwarder address. A user address there makes the funds unrecoverable. PAYEEPROOF sets these for you.</span>
      </p>
    </Card>
  );
}
