'use client';
import { Button, enter, Skeleton } from '@/components/ui';
import { invoiceHref, newestFirst, supplierOf } from '@/components/invoices/parts';
import { useAudit } from '@/hooks/queries';
import { pendingChange } from '@/lib/audit';
import { formatAmount } from '@/lib/format';
import { T } from '@/lib/theme';
import type { AuditEntry, Invoice, Supplier } from '@/types/api';

/** Whether the latest signed change for this supplier still waits for the buyer. Undefined until the trail is loaded. */
function changeWaits(entries: AuditEntry[] | undefined, supplier: Supplier) {
  return entries && pendingChange(entries, supplier) !== null;
}

function describe(blocked: Invoice[], supplier: Supplier | undefined, entries: AuditEntry[] | undefined) {
  const i = blocked[0];
  const many = blocked.length > 1;
  const lead = many ? `${blocked.length} invoices are blocked. The newest` : 'One invoice';
  const wrongAddress = Boolean(supplier && i.beneficiary && i.beneficiary !== supplier.payoutDestination);
  const title = !supplier ? `${lead} is from a supplier that is not registered.`
    : wrongAddress ? `${lead} asks to pay an address ${supplier.legalName} never authorised.`
    : `${lead} from ${supplier.legalName} is held by screening.`;
  const held = i.amountMinor ? `${formatAmount(i.amountMinor)} ${i.currency ?? 'USDC'} held.` : 'Payment is held.';
  const pending = supplier && wrongAddress ? changeWaits(entries, supplier) : undefined;
  const change = pending === undefined ? '' : pending ? ' A signed change is waiting for your approval.' : ' No signed change is pending.';
  return { title, body: held + change };
}

export function SayCard({ invoices, suppliers }: { invoices: Invoice[] | undefined; suppliers: Supplier[] | undefined }) {
  const audit = useAudit();
  const blocked = newestFirst(invoices?.filter((i) => i.status === 'BLOCKED') ?? []);
  const ready = invoices && suppliers;
  const say = !ready ? null : blocked.length
    ? describe(blocked, supplierOf(suppliers, blocked[0]), audit.data?.entries)
    : { title: 'No invoice is being held right now.', body: 'Each one is screened against the address its supplier signed for.' };
  return (
    <section className="rise" style={{ ...enter(2), flex: '1.25 1 290px', minWidth: 0, boxSizing: 'border-box', background: T.card, borderRadius: 24, padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 12 }}>
      {say ? (
        <>
          <h2 style={{ margin: 0, fontSize: 27, lineHeight: 1.25, fontWeight: 400, letterSpacing: '-.025em', textWrap: 'balance', overflowWrap: 'anywhere' }}>{say.title}</h2>
          <p style={{ margin: '0 0 20px', fontSize: 14, color: T.mute }}>{say.body}</p>
          <div style={{ marginTop: 'auto' }}>
            {blocked.length ? <Button href={invoiceHref(blocked[0])}>Review blocked invoice</Button> : <Button href="/invoices">View invoices</Button>}
          </div>
        </>
      ) : <><Skeleton height={28} /><Skeleton height={28} width="80%" /><Skeleton width="60%" /></>}
    </section>
  );
}
