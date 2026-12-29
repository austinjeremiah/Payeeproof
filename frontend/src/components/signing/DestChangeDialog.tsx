'use client';
import { useRef, useState } from 'react';
import { Button, DefList, Dialog, ErrorState, Field, INPUT, Icon, Mono, TxLink, spacedAddress, toast } from '@/components/ui';
import { useRequestChange, useSignedActions } from '@/hooks/mutations';
import { useSigner } from '@/hooks/signer';
import { useWallet } from '@/hooks/wallet';
import { isStellarAddress } from '@/lib/address';
import { shortAddr } from '@/lib/format';
import { T } from '@/lib/theme';
import type { PendingChange, Supplier } from '@/types/api';
import { SignatureBytes } from './SignatureBytes';
import { useAudit } from '@/hooks/queries';
import { pendingChange } from '@/lib/audit';
import { useKeepFocus } from './useKeepFocus';

const TITLE = 'Change payout address';
const STEP = { margin: 0, fontSize: 13.5, color: T.mute } as const;
const CAPTION = { color: T.mute, fontSize: 14 } as const;

interface Props {
  supplier: Supplier; /** pre-fills the new address */ initialDestination?: string;
  /** true when that address came from a blocked invoice */ fromInvoice?: boolean;
  onClose: () => void; /** after the buyer approves */ onDone?: () => void;
}
interface Signed { pending: PendingChange; txHash: string }

/** Two signatures: the supplier signs the new address with ML-DSA-65, then the buyer approves it. */
export function DestChangeDialog(props: Props) {
  // Held here, not derived from the supplier, so a refetch cannot move the dialog between steps.
  const [signed, setSigned] = useState<Signed | null>(null);
  return signed
    ? <ApproveStep {...props} signed={signed} />
    : <RequestStep {...props} onSigned={setSigned} />;
}

function RequestStep({ supplier, initialDestination = '', fromInvoice, onClose, onSigned }: Props & { onSigned: (s: Signed) => void }) {
  const request = useRequestChange();
  const [address, setAddress] = useState(initialDestination);
  const [touched, setTouched] = useState(false);
  const lock = useRef(false);
  const busy = request.isPending;
  const waiting = pendingChange(useAudit().data?.entries, supplier);
  useKeepFocus(busy);

  const nonce = Number(supplier.nonce) + 1;
  const valid = isStellarAddress(address);
  const current = address === supplier.payoutDestination;
  const error = current ? 'This is already the registered payout address.'
    : !valid && (address.length >= 56 || (touched && address)) ? 'Not a valid Stellar address.' : null;
  const blocked = !supplier.mldsaPublicKey ? 'This supplier has no ML-DSA-65 key on file'
    : !valid || current ? 'Enter a new, valid Stellar address' : null;

  function sign() {
    if (blocked || lock.current) return;
    lock.current = true;
    request.mutateAsync({ supplierId: supplier.supplierId, newDestination: address, nonce })
      .then(onSigned, () => {}) // the error is rendered from request.error
      .finally(() => { lock.current = false; });
  }

  return (
    <Dialog title={TITLE} width={620} onClose={onClose} locked={Boolean(busy)} foot={busy
      ? <Button busy="Signing and submitting…">Sign with ML-DSA-65 key</Button>
      : <>
        <Button kind="ghost" onClick={onClose}>Cancel</Button>
        <Button icon="key" disabledReason={blocked} onClick={sign}>Sign with ML-DSA-65 key</Button>
      </>}>
      <p style={STEP}>Signature 1 of 2 · supplier</p>
      <p style={{ margin: 0, color: T.soft, textWrap: 'pretty' }}>The supplier signs this change with its post-quantum key. PAYEEPROOF will not accept an address change without it.</p>
      {waiting && !busy && (
        <div role="status" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between', background: T.mint, borderRadius: 20, padding: '14px 14px 14px 18px' }}>
          <div style={{ flex: '1 1 260px', minWidth: 0 }}>
            <strong style={{ fontWeight: 600 }}>A signed change is waiting for you</strong>
            <p style={{ margin: '2px 0 0', color: T.soft, fontSize: 14 }}>The supplier already signed <Mono>{shortAddr(waiting.pending.newDestination)}</Mono>.</p>
          </div>
          <Button onClick={() => onSigned(waiting)}>Review and approve</Button>
        </div>
      )}
      <DefList rows={[
        ['Current', <Mono key="c" color={T.mute}>{shortAddr(supplier.payoutDestination)}</Mono>],
        ['Nonce', <span key="n"><Mono>{nonce}</Mono> <span style={{ color: T.mute, fontSize: 13 }}>read from chain</span></span>],
      ]} />
      <Field id="newaddr" label="New payout address" error={error}
        help={fromInvoice ? 'Pre-filled from the invoice. Check it with the supplier before they sign.' : 'Check it with the supplier before they sign.'}>
        <input id="newaddr" value={address} readOnly={busy} autoComplete="off" spellCheck={false} aria-invalid={Boolean(error)}
          onChange={(e) => { setAddress(e.target.value.replace(/\s/g, '')); request.reset(); }}
          onBlur={() => setTouched(true)} onKeyDown={(e) => { if (e.key === 'Enter') sign(); }}
          style={{ ...INPUT, fontFamily: T.mono, fontSize: 12.5, ...(error ? { border: `1.5px solid ${T.red}` } : {}) }} />
      </Field>
      {!supplier.mldsaPublicKey && <p style={{ margin: 0, fontSize: 13.5, color: T.amberText }}>{supplier.legalName} has no ML-DSA-65 key on file, so it cannot sign an address change.</p>}
      <SignatureBytes supplierId={supplier.supplierId} destination={address} nonce={nonce} />
      {request.error && <ErrorState error={request.error} />}
    </Dialog>
  );
}

function ApproveStep({ supplier, signed: { pending, txHash }, onClose, onDone }: Props & { signed: Signed }) {
  const actions = useSignedActions();
  const wallet = useWallet(), signer = useSigner();
  const [error, setError] = useState<unknown>(null);
  const [running, setRunning] = useState(false);
  const lock = useRef(false);
  useKeepFocus(running);

  async function approve() {
    if (lock.current) return;
    lock.current = true;
    setRunning(true);
    setError(null);
    try {
      const result = await actions.approveChange(supplier.supplierId);
      toast('Payout address updated', result.txHash ? { body: <TxLink hash={result.txHash} /> } : {});
      onDone?.();
      onClose();
    } catch (e) {
      setError(e);
    } finally {
      lock.current = false;
      setRunning(false);
    }
  }

  return (
    <Dialog title={TITLE} onClose={onClose} locked={Boolean(running)} foot={running
      ? <Button busy={actions.label}>{signer.approve}</Button>
      : <>
        <Button kind="ghost" onClick={onClose}>Later</Button>
        <Button icon={signer.icon} disabledReason={wallet.reason} onClick={() => void approve()}>{signer.approve}</Button>
      </>}>
      <p style={STEP}>Signature 2 of 2 · buyer</p>
      <div role="status" style={{ display: 'flex', gap: 12, alignItems: 'flex-start', background: T.mint, borderRadius: 20, padding: 18 }}>
        <span style={{ color: T.greenText, display: 'flex', marginTop: 2 }}><Icon name="check" size={19} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
            <strong style={{ fontWeight: 600 }}>Signature verified on-chain</strong><TxLink hash={txHash} />
          </div>
          <p style={{ margin: '4px 0 0', color: T.soft, fontSize: 14.5 }}>Soroban verified the ML-DSA-65 signature. The change is pending your approval.</p>
        </div>
      </div>
      <div><p style={{ margin: '0 0 4px', ...CAPTION }}>Old</p><Mono color={T.mute} size={15}>{shortAddr(pending.oldDestination)}</Mono></div>
      <div>
        <p style={{ margin: '0 0 6px', ...CAPTION }}>New</p>
        <div style={{ border: `1.5px solid ${T.ink}`, borderRadius: 15, padding: 14, fontFamily: T.mono, fontSize: 14, color: T.ink, overflowWrap: 'anywhere' }}>{spacedAddress(pending.newDestination)}</div>
      </div>
      <p style={{ margin: 0, textWrap: 'pretty' }}>Approving will make this the only address PAYEEPROOF pays for {supplier.legalName}.</p>
      {error ? <ErrorState error={error} /> : null}
    </Dialog>
  );
}
