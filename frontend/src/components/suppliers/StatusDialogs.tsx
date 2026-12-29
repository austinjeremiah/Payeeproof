'use client';
import type { ReactNode } from 'react';
import { Button, Dialog, ErrorState, TxLink, toast } from '@/components/ui';
import { useReactivateSupplier, useSuspendSupplier } from '@/hooks/mutations';
import type { Supplier } from '@/types/api';

interface Props { supplier: Supplier; onClose: () => void }
interface Copy { title: string; busy: string; done: string; danger?: boolean; children: ReactNode }

function ConfirmDialog({ supplier, onClose, action, title, busy, done, danger, children }: Props & Copy & { action: ReturnType<typeof useSuspendSupplier> }) {
  const pending = action.isPending;
  const close = () => { if (!pending) onClose(); };
  const confirm = () => action.mutate(supplier.supplierId, {
    onSuccess: ({ txHash }) => { toast(`${supplier.legalName} ${done}`, { body: <TxLink hash={txHash} /> }); onClose(); },
  });
  return (
    <Dialog title={title} onClose={close} foot={<>
      <Button kind="ghost" onClick={close} disabledReason={pending ? 'Waiting for Stellar.' : null}>Cancel</Button>
      <Button kind={danger ? 'danger' : undefined} busy={pending ? busy : null} onClick={confirm}>{title}</Button>
    </>}>
      <p style={{ margin: 0, textWrap: 'pretty', overflowWrap: 'anywhere' }}>{children}</p>
      {action.error && <ErrorState error={action.error} />}
    </Dialog>
  );
}
const Name = ({ supplier }: { supplier: Supplier }) => <strong style={{ fontWeight: 600 }}>{supplier.legalName}</strong>;

/** Confirmations shared by the list and the detail page. Mount only while open. */
export function SuspendDialog(p: Props) {
  return (
    <ConfirmDialog {...p} action={useSuspendSupplier()} title="Suspend supplier" busy="Suspending…" done="suspended" danger>
      Payments to <Name supplier={p.supplier} /> will be frozen and its payout address can’t be changed until you reactivate it.
      The suspension is recorded on-chain.
    </ConfirmDialog>
  );
}
export function ReactivateDialog(p: Props) {
  return (
    <ConfirmDialog {...p} action={useReactivateSupplier()} title="Reactivate supplier" busy="Reactivating…" done="reactivated">
      Payments to <Name supplier={p.supplier} /> can resume, to the same payout address. Any approval given before the suspension has to be given again.
      The change is recorded on-chain.
    </ConfirmDialog>
  );
}
