'use client';
import { useState } from 'react';
import { ActivityCard } from '@/components/treasury/ActivityCard';
import { BlendCard } from '@/components/treasury/BlendCard';
import { CctpCard } from '@/components/treasury/CctpCard';
import { MoveDialog, type MoveKind } from '@/components/treasury/MoveDialog';
import { Button, PageHeader, Skeleton, SMALL, StatAction, StatStrip } from '@/components/ui';
import { useTreasury } from '@/hooks/queries';
import { env } from '@/lib/env';
import { formatAmount, formatPercent } from '@/lib/format';
import { T } from '@/lib/theme';

export function Treasury() {
  const { data, error, refetch } = useTreasury();
  const [move, setMove] = useState<MoveKind | null>(null);
  const lend = data?.lendCurrency ?? 'XLM';
  const operating = data ? data.balances.find((b) => b.currency === 'USDC')?.amountMinor ?? '0' : null;
  const lendable = data?.lendableMinor ?? null, position = data?.blendPosition;
  const supplied = data ? position?.suppliedMinor ?? '0' : null;
  const withdrawable = data ? String(BigInt(position?.suppliedMinor ?? 0) + BigInt(position?.earnedMinor ?? 0)) : null;

  const unloaded = 'Treasury data is not loaded yet.';
  const supplyReason = lendable === null ? unloaded : BigInt(lendable) > 0n ? null : `No ${lend} to spare in this account.`;
  const withdrawReason = withdrawable === null ? unloaded : BigInt(withdrawable) > 0n ? null : 'Nothing is supplied to Blend yet.';

  const value = (text: string | null) => data ? text : error ? '—' : <Skeleton width={170} height={32} />;
  const money = (minor: string | null) => value(minor === null ? null : formatAmount(minor));

  return (
    <>
      <PageHeader title="Treasury" sub="Operating balance, DeFi yield and cross-chain inbound"
        cta={<Button disabledReason={supplyReason} onClick={() => setMove('supply')}>Supply to Blend</Button>} />
      <StatStrip order={1}>
        <StatAction label="Operating balance, pays invoices" value={money(operating)} unit="USDC">
          <Button kind="ghost" style={SMALL} href={env.faucetUrl || undefined} disabledReason={env.faucetUrl ? null : 'No faucet is configured.'}>Fund on testnet</Button>
        </StatAction>
        <StatAction label="Supplied to Blend" value={money(supplied)} unit={lend}>
          <Button kind="ghost" style={SMALL} disabledReason={withdrawReason} onClick={() => setMove('withdraw')}>Withdraw</Button>
        </StatAction>
        <StatAction label="Current APY" value={value(formatPercent(data?.yieldApy, (data?.yieldApy ?? 0) >= 1 ? 0 : 1))}>
          <span style={{ color: T.mute, minHeight: 36, display: 'flex', alignItems: 'center', fontSize: 14 }}>Testnet rate, via Blend v2.1</span>
        </StatAction>
      </StatStrip>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'stretch' }}>
        <BlendCard data={data} error={error} onRetry={() => void refetch()} currency={lend} lendable={lendable}
          supplyReason={supplyReason} withdrawReason={withdrawReason} onMove={setMove} />
        <CctpCard />
      </div>
      <ActivityCard lendCurrency={lend} />
      {move && <MoveDialog kind={move} currency={lend} available={(move === 'supply' ? lendable : withdrawable) ?? '0'} onClose={() => setMove(null)} />}
    </>
  );
}
