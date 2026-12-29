'use client';
import { useState, type CSSProperties, type FormEvent } from 'react';
import { Button, Dialog, ErrorState, Field, INPUT, TxLink, toast } from '@/components/ui';
import { useCreateSupplier } from '@/hooks/mutations';
import { isStellarAddress } from '@/lib/address';
import { T } from '@/lib/theme';
import type { Supplier } from '@/types/api';

type Key = 'legalName' | 'taxId' | 'payoutDestination';
const MONO: CSSProperties = { ...INPUT, fontSize: 12.5, fontFamily: T.mono };
const ringed = (style: CSSProperties, bad: boolean): CSSProperties => (bad ? { ...style, border: `1.5px solid ${T.red}` } : style);

/** Messages from a zod-flattened VALIDATION_FAILED response, by field. */
function fieldErrorsOf(details: unknown): Partial<Record<Key, string>> {
  const fields = (details as { fieldErrors?: Record<string, unknown> } | null | undefined)?.fieldErrors ?? {};
  return Object.fromEntries(Object.entries(fields).flatMap(([k, v]) => (Array.isArray(v) && typeof v[0] === 'string' ? [[k, v[0]]] : [])));
}

/** Mount only while open. `suppliers` is the loaded list, used to point out duplicates before submitting. */
export function RegisterDialog({ suppliers, onClose }: { suppliers: Supplier[]; onClose: () => void }) {
  const [form, setForm] = useState({ legalName: '', taxId: '', payoutDestination: '' });
  const [generateKey, setGenerateKey] = useState(true);
  const [left, setLeft] = useState(false); // the address field has been blurred
  const create = useCreateSupplier();

  const name = form.legalName.trim(), taxId = form.taxId.trim(), address = form.payoutDestination;
  const valid = isStellarAddress(address);
  const twin = suppliers.find((s) => s.legalName.trim().toLowerCase() === name.toLowerCase() && s.taxId.trim() === taxId);
  const sharing = valid ? suppliers.find((s) => s.payoutDestination === address) : undefined;
  const reason = name.length < 2 ? 'Enter the legal name first.'
    : !taxId ? 'Enter the tax ID first.'
    : !valid ? 'Enter a valid payout address first.'
    : twin ? 'This supplier is already registered.' : null;

  const server = create.error?.code === 'VALIDATION_FAILED' ? fieldErrorsOf(create.error.details) : {};
  const addressError = server.payoutDestination ?? (!valid && address && (left || address.length >= 56) ? 'Not a valid Stellar address.' : null);
  const set = (k: Key, value: string) => { setForm((f) => ({ ...f, [k]: value })); if (create.error) create.reset(); };
  const close = () => { if (!create.isPending) onClose(); };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (reason || create.isPending) return;
    create.mutate({ legalName: name, taxId, payoutDestination: address, generateKey }, {
      onSuccess: (s) => {
        toast(s.onChain ? `${s.legalName} registered` : `${s.legalName} saved as pending`, { action: { label: 'View', href: `/suppliers/${s.supplierId}` }, body: s.txHash ? <TxLink hash={s.txHash} /> : undefined });
        onClose();
      },
    });
  };

  const text = (k: Key, id: string, label: string, autoFocus = false) => (
    <Field id={id} label={label} error={server[k]}>
      <input id={id} value={form[k]} onChange={(e) => set(k, e.target.value)} autoComplete="off" data-autofocus={autoFocus || undefined}
        aria-invalid={Boolean(server[k])} style={ringed(INPUT, Boolean(server[k]))} />
    </Field>
  );

  return (
    <Dialog title="Register supplier" onClose={close} foot={<>
      <Button kind="ghost" onClick={close} disabledReason={create.isPending ? 'Registering now.' : null}>Cancel</Button>
      <Button type="submit" form="register-supplier" busy={create.isPending ? (generateKey ? 'Registering on Stellar…' : 'Saving…') : null} disabledReason={reason}>Register supplier</Button>
    </>}>
      <form id="register-supplier" onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {text('legalName', 'ln', 'Legal name', true)}
        {text('taxId', 'ti', 'Tax ID')}
        {twin && <span role="alert" style={{ marginTop: -12, fontSize: 13, color: T.redText, overflowWrap: 'anywhere' }}>{twin.legalName} is already registered with this tax ID.</span>}
        <Field id="pd" label="Payout destination" error={addressError} help="The only address PAYEEPROOF will ever pay.">
          <input id="pd" value={address} onChange={(e) => set('payoutDestination', e.target.value.trim())} onBlur={() => setLeft(true)}
            autoComplete="off" spellCheck={false} aria-invalid={Boolean(addressError)} style={ringed(MONO, Boolean(addressError))} />
          {sharing && !twin && <span role="status" style={{ fontSize: 13, color: T.amberText, overflowWrap: 'anywhere' }}>This address is already registered to {sharing.legalName}.</span>}
        </Field>
        <div style={{ borderTop: `1px solid ${T.line}`, paddingTop: 16, display: 'flex', gap: 12 }}>
          <input type="checkbox" id="gk" checked={generateKey} onChange={() => setGenerateKey((g) => !g)} style={{ width: 20, height: 20, margin: '1px 0 0', accentColor: T.ink, flex: 'none' }} />
          <label htmlFor="gk">
            <span style={{ fontWeight: 600 }}>Generate an ML-DSA-65 key for this supplier</span><br />
            <span style={{ fontSize: 13.5, color: T.mute }}>{generateKey
              ? 'Demo only. The supplier would normally hold this key itself.'
              : 'Without a key the supplier is saved as pending and is not registered on-chain.'}</span>
          </label>
        </div>
      </form>
      {create.error && <ErrorState error={create.error} />}
    </Dialog>
  );
}
