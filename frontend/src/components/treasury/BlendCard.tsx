'use client';
import { Amount, Button, Card, CopyField, DefList, EmptyState, ErrorState, Skeleton, useExplorerBase } from '@/components/ui';
import { useConfig } from '@/hooks/queries';
import { explorerContract, formatAmount } from '@/lib/format';
import { T } from '@/lib/theme';
import type { Treasury } from '@/types/api';
import type { MoveKind } from './MoveDialog';

interface Props {
  data: Treasury | undefined; error: unknown; onRetry: () => void; currency: string; /** what the account can still supply */ lendable: string | null;
  supplyReason: string | null; withdrawReason: string | null; onMove: (kind: MoveKind) => void;
}

export function BlendCard({ data, error, onRetry, currency, lendable, supplyReason, withdrawReason, onMove }: Props) {
  const base = useExplorerBase();
  const configured = useConfig().data?.external.blendPool;
  const position = data?.blendPosition;
  const poolId = position?.poolId || configured;
  return (
    <Card title="Blend position" order={2} style={{ flex: '1 1 440px' }}
      right={<Button kind="link" icon="ext" href={poolId && base ? explorerContract(base, poolId) : undefined}
        disabledReason={poolId && base ? null : 'No pool address yet.'}>Explorer</Button>}
      foot={<>
        <span />
        <span style={{ display: 'inline-flex', gap: 10 }}>
          <Button kind="ghost" disabledReason={withdrawReason} onClick={() => onMove('withdraw')}>Withdraw</Button>
          <Button disabledReason={supplyReason} onClick={() => onMove('supply')}>Supply</Button>
        </span>
      </>}>
      {position ? (
        <DefList rows={[
          ['Pool', <CopyField key="p" value={position.poolId} />],
          ['Supplied', <Amount key="s" minor={position.suppliedMinor} currency={currency} />],
          ['Available to supply', <Amount key="a" minor={lendable} currency={currency} />],
          ['Earned', <Amount key="e" minor={position.earnedMinor} currency={currency} />],
          ['b-token balance', <span key="b" style={{ fontVariantNumeric: 'tabular-nums' }}>{formatAmount(position.bTokenMinor)}</span>],
        ]} />
      ) : data ? (
        <EmptyState icon="bank" title="Not supplied yet" body={`Supply ${currency} to the Blend pool to start earning.`} />
      ) : error ? <ErrorState error={error} onRetry={onRetry} /> : (
        <DefList rows={['Pool', 'Supplied', 'Available to supply', 'Earned', 'b-token balance'].map((k) => [k, <Skeleton key={k} width={140} />])} />
      )}
      {data && currency !== 'USDC' && (
        <p style={{ margin: '14px 0 0', fontSize: 14, color: T.soft, textWrap: 'pretty' }}>Blend’s testnet pool does not take this app’s test USDC, so the app lends {currency}. Invoices are still paid from the USDC balance.</p>
      )}
    </Card>
  );
}
