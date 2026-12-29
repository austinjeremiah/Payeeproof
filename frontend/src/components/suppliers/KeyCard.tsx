'use client';
import { Button, Card, DefList, ErrorState, Mono, Note, PqBadge, TxLink, toast } from '@/components/ui';
import { useAddSupplierKey } from '@/hooks/mutations';
import { DEST_CHANGE_CONTEXT } from '@/lib/address';
import { T } from '@/lib/theme';
import type { Supplier } from '@/types/api';

/** Protocol constants from FIPS 204 and 00-CONTRACT §8, identical for every supplier. */
const SCHEME: [string, React.ReactNode][] = [
  ['Scheme', 'ML-DSA-65'], ['Standard', 'FIPS 204'], ['Key size', '1,952 bytes'], ['Signature size', '3,309 bytes'],
  ['Context', <Mono key="c" size={12.5} color={T.ink}>{DEST_CHANGE_CONTEXT}</Mono>],
];

function NoKey({ supplier }: { supplier: Supplier }) {
  const add = useAddSupplierKey();
  const generate = () => add.mutate(supplier.supplierId, {
    onSuccess: ({ txHash }) => toast(`Key registered for ${supplier.legalName}`, { body: <TxLink hash={txHash} /> }),
  });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 16 }}>
      <Note>
        <strong style={{ fontWeight: 600 }}>No ML-DSA-65 key on file.</strong>{' '}
        <span style={{ color: T.soft }}>Without one this supplier can’t be registered on-chain, and a change to its payout address can’t be verified.</span>
      </Note>
      <Button icon="key" busy={add.isPending ? 'Registering on Stellar…' : null} onClick={generate}>Generate demo key</Button>
      <span style={{ fontSize: 13.5, color: T.mute }}>Demo only. The supplier would normally hold this key itself.</span>
      {add.error && <ErrorState error={add.error} />}
    </div>
  );
}

export function KeyCard({ supplier }: { supplier: Supplier }) {
  const hasKey = Boolean(supplier.mldsaPublicKey);
  return (
    <Card title="Post-quantum key" order={2} style={{ flex: '1 1 320px' }} right={<PqBadge hasKey={hasKey} />}>
      {hasKey ? <>
        <DefList rows={SCHEME} />
        <p style={{ margin: '16px 0 0', color: T.soft, fontSize: 14.5, textWrap: 'pretty' }}>
          Verified on-chain by Soroban’s Protocol 30 <Mono>ml_dsa_65_verify</Mono> host function.
        </p>
      </> : <NoKey supplier={supplier} />}
    </Card>
  );
}
