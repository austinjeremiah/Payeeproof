import type { ReactNode } from 'react';
import { Button, Card, DefList, Icon, Mono, Skeleton } from '@/components/ui';
import { formatAmount, formatDate, formatPercent, shortAddr } from '@/lib/format';
import { T } from '@/lib/theme';
import type { Extraction } from '@/types/api';
import type { Fields } from './fields';

export type PayeeState = 'authorised' | 'refused' | 'unchecked';

function Payee({ address, state }: { address: string; state: PayeeState }) {
  const color = state === 'refused' ? T.redText : state === 'authorised' ? T.greenText : T.ink;
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, color }}>
      <Mono color={color}>{shortAddr(address)}</Mono>
      {state === 'refused' && <><Icon name="warn" size={15} />Not authorised</>}
    </span>
  );
}

export function ExtractedFields({ fields: f, extraction, reading, payee, onRescreen, busy, disabledReason }: {
  fields: Fields; extraction: Extraction | null; reading: boolean; payee: PayeeState;
  onRescreen: () => void; busy: string | null; disabledReason: string | null;
}) {
  const row = (value: string | null, skeleton: number, draw: (v: string) => ReactNode) => {
    if (value !== null) return <span className="fadein" style={{ display: 'inline-block', maxWidth: '100%', overflowWrap: 'anywhere' }}>{draw(value)}</span>;
    return reading ? <Skeleton width={skeleton} /> : '—';
  };
  const engine = extraction && (reading ? extraction.engine : `${extraction.engine} · ${formatPercent(extraction.confidence, 0)} confidence`);
  return (
    <Card order={2} title="Extracted fields" pad="4px 22px 14px" right={<span style={{ fontSize: 13.5, color: T.mute }}>{engine}</span>}
      foot={<><span /><Button kind="ghost" icon="refresh" onClick={onRescreen} busy={busy} disabledReason={disabledReason}>Re-screen</Button></>}>
      <DefList rows={[
        ['Invoice number', row(f.number, 120, (v) => <span style={{ fontVariantNumeric: 'tabular-nums' }}>{v}</span>)],
        ['Supplier', row(f.supplierName, 190, (v) => v)],
        ['Amount', row(f.amountMinor, 130, (v) => <><strong style={{ fontVariantNumeric: 'tabular-nums' }}>{formatAmount(v)}</strong> {f.currency}</>)],
        ['Due', row(f.dueDate, 90, (v) => formatDate(v))],
        ['Pays to', row(f.beneficiary, 180, (v) => <Payee address={v} state={payee} />)],
      ]} />
    </Card>
  );
}
