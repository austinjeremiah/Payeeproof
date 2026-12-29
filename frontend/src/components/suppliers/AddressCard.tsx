'use client';
import { Button, Card, copyText, DefList, FullAddress, Mono, SMALL, useExplorerBase } from '@/components/ui';
import { useCooldownSecs, withinCooldown } from '@/hooks/queries';
import { explorerAccount, formatDuration, timeAgo } from '@/lib/format';
import { T } from '@/lib/theme';
import type { Supplier } from '@/types/api';
import { changeBlockedReason, suspendBlockedReason } from './shared';

export function AddressCard({ supplier, onChange, onSuspend, onReactivate }: { supplier: Supplier; onChange: () => void; onSuspend: () => void; onReactivate: () => void }) {
  const base = useExplorerBase();
  const cooldown = useCooldownSecs();
  const { payoutDestination: address, lastChangeAt } = supplier;
  return (
    <Card title="Authorised payout address" order={1} style={{ flex: '2 1 520px' }} foot={<>
      {supplier.status === 'SUSPENDED'
        ? <Button kind="ghost" onClick={onReactivate}>Reactivate supplier</Button>
        : <Button kind="danger" onClick={onSuspend} disabledReason={suspendBlockedReason(supplier)}>Suspend supplier</Button>}
      <Button onClick={onChange} disabledReason={changeBlockedReason(supplier)}>Change payout address</Button>
    </>}>
      <FullAddress value={address} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, margin: '18px 0 16px' }}>
        <Button kind="ghost" icon="copy" style={SMALL} onClick={() => void copyText(address)}>Copy address</Button>
        <Button kind="ghost" icon="ext" style={SMALL} href={explorerAccount(base, address)}>Explorer</Button>
      </div>
      <DefList rows={[
        ['Changed', withinCooldown(supplier, cooldown)
          ? <span style={{ color: T.amberText }}>{timeAgo(lastChangeAt)}, within the cooldown window</span>
          : timeAgo(lastChangeAt)],
        ['Nonce', <Mono key="n">{supplier.nonce}</Mono>],
        ['Cooldown', formatDuration(cooldown)],
      ]} />
    </Card>
  );
}
