'use client';
import { useRef, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { Button, DefList, Dialog, ErrorState, INPUT, Icon, Mono, Skeleton, TxLink, toast } from '@/components/ui';
import { keys, useCooldownSecs, useSuppliers, withinCooldown } from '@/hooks/queries';
import { useSignedActions } from '@/hooks/mutations';
import { useSigner } from '@/hooks/signer';
import { useWallet } from '@/hooks/wallet';
import { api, ApiError } from '@/lib/api';
import { formatAmount, shortAddr, sumMinor, timeAgoLong } from '@/lib/format';
import { useLive } from '@/lib/query-context';
import { T } from '@/lib/theme';
import type { Invoice, InvoiceDetail, Supplier } from '@/types/api';
import { useKeepFocus } from './useKeepFocus';

const unique = <T,>(xs: T[]) => [...new Set(xs)];
const NOTE = { fontSize: 13.5, color: T.mute } as const;

interface Warning { key: string; name: string; changedAt: string | null; detail: string | null }

/** Approve one or more VERIFIED invoices, one after another. */
export function ApproveDialog({ invoices, onClose, onDone }: { invoices: Invoice[]; onClose: () => void; /** after every invoice is approved */ onDone?: () => void }) {
  // Frozen at open: the caller's list refetches while we sign.
  const [list] = useState(invoices);
  const live = useLive();
  const suppliers = useSuppliers();
  const details = useQueries({
    queries: list.map((i) => ({
      queryKey: keys.invoice(i.invoiceId), enabled: live,
      queryFn: () => api<InvoiceDetail>(`/invoices/${i.invoiceId}`),
    })),
  });
  const cooldown = useCooldownSecs();
  const wallet = useWallet(), signer = useSigner();
  const actions = useSignedActions();
  const [typed, setTyped] = useState('');
  const [running, setRunning] = useState<number | null>(null);
  const [approved, setApproved] = useState<Record<string, string | null>>({});
  const [error, setError] = useState<unknown>(null);
  const lock = useRef(false);
  useKeepFocus(running === null);

  const supplierOf = (i: Invoice) => suppliers.data?.items.find((s) => s.supplierId === i.supplierId);
  const nameOf = (i: Invoice) => supplierOf(i)?.legalName ?? 'Unregistered supplier';

  const warnings = list.flatMap((invoice, n): Warning[] => {
    const supplier: Supplier | undefined = supplierOf(invoice);
    const warn = details[n]?.data?.findings.find((f) => f.severity === 'WARN');
    const recent = withinCooldown(supplier, cooldown);
    if (!warn && !recent) return [];
    const changed = recent || warn?.code === 'DESTINATION_RECENTLY_CHANGED';
    return [{
      key: changed ? invoice.supplierId ?? invoice.invoiceId : invoice.invoiceId, name: nameOf(invoice),
      changedAt: changed ? supplier?.lastChangeAt ?? null : null, detail: warn?.detail ?? null,
    }];
  }).filter((w, n, all) => all.findIndex((x) => x.key === w.key) === n);
  const needsConfirm = warnings.length > 0;

  const loadError = (!suppliers.data && suppliers.error) || details.find((d) => !d.data && d.error)?.error;
  const loading = !suppliers.data || details.some((d) => !d.data);
  const retryLoad = () => { void suppliers.refetch(); details.forEach((d) => void d.refetch()); };

  async function approve() {
    if (lock.current) return;
    lock.current = true;
    setError(null);
    const done = { ...approved };
    try {
      for (const [n, invoice] of list.entries()) {
        if (invoice.invoiceId in done) continue;
        setRunning(n);
        const result = await actions.approveInvoice(invoice.invoiceId, needsConfirm ? typed.trim() : undefined);
        done[invoice.invoiceId] = result.txHash ?? null;
        setApproved({ ...done });
      }
      const hashes = Object.values(done).filter((h): h is string => Boolean(h));
      toast('Approved', hashes.length ? { body: <span style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>{hashes.map((h) => <TxLink key={h} hash={h} />)}</span> } : {});
      onDone?.();
      onClose();
    } catch (e) {
      setError(e);
    } finally {
      lock.current = false;
      setRunning(null);
    }
  }

  const busy = running === null ? null
    : `${actions.label}${list.length > 1 ? ` ${running + 1} of ${list.length}` : ''}`;
  const blocked = wallet.reason
    ?? (loading ? 'Checking the invoice against the registry' : null)
    ?? (needsConfirm && typed.trim() !== 'APPROVE' ? 'Type APPROVE to continue' : null);
  const count = Object.keys(approved).length;

  return (
    <Dialog title="Approve payment" onClose={onClose} locked={running !== null} foot={<>
      <Button kind="ghost" onClick={onClose} disabledReason={running === null ? null : 'Signing is in progress'}>Cancel</Button>
      <Button icon={signer.icon} busy={busy} disabledReason={blocked} onClick={() => void approve()}>{signer.approve}</Button>
    </>}>
      <Summary list={list} loading={!suppliers.data} supplierOf={supplierOf} nameOf={nameOf} />
      <div style={{ background: T.bg, borderRadius: 20, padding: 16 }}>
        <h3 style={{ margin: '0 0 8px', fontSize: 14, fontWeight: 600 }}>What gets signed</h3>
        <Mono color={T.ink}>payment_policy.evaluate</Mono>
        <p style={{ margin: '8px 0 0', color: T.soft, fontSize: 14, textWrap: 'pretty' }}>{signer.authorises} an on-chain policy evaluation that binds this decision to the supplier’s current registry state.</p>
      </div>
      {needsConfirm && <Confirm warnings={warnings} several={list.length > 1} typed={typed} onType={setTyped} locked={running !== null} />}
      {loadError ? <ErrorState error={loadError as ApiError} onRetry={retryLoad} /> : null}
      {error ? <ErrorState error={error} /> : null}
      {error && count > 0 ? <p role="status" style={{ margin: 0, ...NOTE }}>{count} of {list.length} approved. Retrying signs only the rest.</p> : null}
    </Dialog>
  );
}

function Summary({ list, loading, supplierOf, nameOf }: {
  list: Invoice[]; loading: boolean; supplierOf: (i: Invoice) => Supplier | undefined; nameOf: (i: Invoice) => string;
}) {
  const several = list.length > 1;
  const currencies = unique(list.map((i) => i.currency ?? 'USDC'));
  const addresses = unique(list.map((i) => i.beneficiary));
  const wrong = list.filter((i) => !i.beneficiary || i.beneficiary !== supplierOf(i)?.payoutDestination).length;
  const color = wrong ? T.redText : T.greenText;
  const n = addresses.length;

  return (
    <DefList rows={[
      ['Supplier', loading ? <Skeleton width={190} /> : unique(list.map(nameOf)).join(', ')],
      ['Amount', currencies.map((c, i) => (
        <span key={c}>{i > 0 && ' + '}<strong style={{ fontVariantNumeric: 'tabular-nums' }}>{formatAmount(sumMinor(list.filter((x) => (x.currency ?? 'USDC') === c).map((x) => x.amountMinor)))}</strong> {c}</span>
      ))],
      ['Pays to', loading ? <Skeleton width={220} /> : (
        <>
          <Mono color={color}>{several ? `${n} ${wrong ? '' : 'authorised '}address${n === 1 ? '' : 'es'}` : shortAddr(list[0]?.beneficiary)}</Mono>{' '}
          <span style={{ ...NOTE, ...(wrong ? { color: T.redText } : {}) }}>
            {wrong ? (several ? `${wrong} of ${list.length} invoices do not match the registry` : 'does not match the registry') : several && n > 1 ? 'match the registry' : 'matches the registry'}
          </span>
        </>
      )],
    ]} />
  );
}

function Confirm({ warnings, several, typed, onType, locked }: {
  warnings: Warning[]; several: boolean; typed: string; onType: (v: string) => void; locked: boolean;
}) {
  return (
    <div style={{ background: T.sand, borderRadius: 20, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
      {warnings.map((w) => (
        <div key={w.key} style={{ display: 'flex', gap: 12 }}>
          <span style={{ color: T.amberText, marginTop: 2, display: 'flex' }}><Icon name="warn" size={18} /></span>
          <p style={{ margin: 0, minWidth: 0 }}>
            <strong style={{ fontWeight: 600 }}>
              {w.changedAt
                ? `${several ? `${w.name}’s` : 'This supplier’s'} payout address changed ${timeAgoLong(w.changedAt)}.`
                : w.detail ?? `${w.name} has a warning on this invoice.`}
            </strong><br />Confirm you have verified this out of band.
          </p>
        </div>
      ))}
      <label htmlFor="confirm" style={{ fontSize: 14 }}>Type <strong>APPROVE</strong> to continue</label>
      <input id="confirm" autoComplete="off" spellCheck={false} value={typed} readOnly={locked} onChange={(e) => onType(e.target.value)} style={{ ...INPUT, background: T.card, fontFamily: T.mono }} />
    </div>
  );
}
