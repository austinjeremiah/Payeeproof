import type { ReactNode } from 'react';
import { Button, Icon, Mono, useExplorerBase } from '@/components/ui';
import { explorerTx, formatAmount, shortAddr, shortTx } from '@/lib/format';
import { T } from '@/lib/theme';
import type { InvoiceDetail } from '@/types/api';

function Banner({ tone, title, text, action }: { tone: 'good' | 'bad'; title: ReactNode; text: ReactNode; action: ReactNode }) {
  const good = tone === 'good';
  return (
    <section className="sheen" role={good ? undefined : 'alert'} style={{ position: 'relative', zIndex: 4, borderRadius: 26, background: good ? T.mint : T.rose, padding: '22px 26px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
      <div style={{ display: 'flex', gap: 14, flex: '1 1 380px', minWidth: 0 }}>
        <span style={{ color: good ? T.greenText : T.redText, display: 'flex', marginTop: 2 }}><Icon name={good ? 'check' : 'warn'} size={22} /></span>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 21, fontWeight: 500, letterSpacing: '-.01em' }}>{title}</h2>
          <p style={{ margin: '3px 0 0', color: T.soft }}>{text}</p>
        </div>
      </div>
      {action}
    </section>
  );
}

const WHITE = { background: T.card };

/** The one-line outcome under the header for every status that is not "reading" or "blocked". */
export function StatusBanner({ invoice, failedAction, moved }: {
  invoice: InvoiceDetail; /** the control that recovers from a failure */ failedAction: ReactNode;
  /** set when the supplier's registered address changed after this invoice was checked: the control that checks it again */ moved: ReactNode;
}) {
  const base = useExplorerBase();
  const pays = <Mono color={T.greenText}>{shortAddr(invoice.beneficiary)}</Mono>;
  const supplier = (
    <Button kind="link" style={WHITE} href={`/suppliers/${invoice.supplierId}`} disabledReason={invoice.supplierId ? null : 'No registered supplier is linked.'}>View supplier</Button>
  );
  const tx = invoice.settlementTxHash;
  if (moved) {
    return <Banner tone="bad" title="The supplier’s address changed after this check"
      text={<>This invoice asks for <Mono color={T.redText}>{shortAddr(invoice.beneficiary)}</Mono>, which is no longer the registered address. Screen it again before paying.</>} action={moved} />;
  }
  switch (invoice.status) {
    case 'VERIFIED':
      return <Banner tone="good" title="Verified · pays the authorised address" text={<>{pays} matches the registry.</>} action={supplier} />;
    case 'APPROVED':
      return <Banner tone="good" title="Approved · ready to pay" text={<>The policy verdict is bound to the supplier’s current registry state. {pays}</>} action={supplier} />;
    case 'SETTLED':
      return <Banner tone="good"
        title={<>Settled · {formatAmount(invoice.amountMinor)} {invoice.currency ?? 'USDC'} paid to <Mono color={T.greenText} size={16}>{shortAddr(invoice.beneficiary)}</Mono></>}
        text={tx ? <>Transaction <Mono>{shortTx(tx)}</Mono></> : 'The transaction reference has not been recorded yet.'}
        action={<Button kind="link" style={WHITE} icon="ext" href={tx ? explorerTx(base, tx) : undefined} disabledReason={tx ? null : 'No transaction hash yet.'}>View on Stellar Expert</Button>} />;
    case 'EXTRACTION_FAILED':
      return <Banner tone="bad" title="The document could not be read" text="No fields were extracted, so nothing has been checked and nothing can be paid. Run screening again." action={failedAction} />;
    case 'SETTLEMENT_FAILED':
      return <Banner tone="bad" title="The payment did not go through" text="Stellar did not settle this invoice. Check the timeline, then pay again." action={failedAction} />;
    default: return null;
  }
}
