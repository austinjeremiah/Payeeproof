import Link from 'next/link';
import { Card, ErrorState, Icon, Skeleton } from '@/components/ui';
import { useSigner } from '@/hooks/signer';
import { T } from '@/lib/theme';
import type { Config } from '@/types/api';

export function ProtectionCard({ features, error, onRetry, blockedHref }: { features: Config['features'] | undefined; error: unknown; onRetry: () => void; blockedHref: string }) {
  const { protection } = useSigner();
  const rows: { label: string; href: string; live: boolean; why?: string }[] = [
    { label: 'ML-DSA-65 supplier keys', href: '/suppliers', live: true },
    { label: 'On-chain policy', href: blockedHref, live: true },
    { label: protection, href: '/approvals', live: true },
    { label: 'Zero-knowledge proofs', href: '/invoices', live: features?.proofs ?? false },
    { label: 'Confidential payments', href: '/invoices', live: features?.confidential ?? false, why: 'The contracts are live. This app does not offer it yet' },
  ];
  const n = rows.filter((r) => r.live).length;
  return (
    <Card order={4} title="Protection" style={{ flex: '1 1 250px' }} pad="0 22px 14px"
      right={features && <span style={{ fontSize: 13, color: n === rows.length ? T.greenText : T.mute }}>{n === rows.length ? 'All live' : `${n} of ${rows.length} in use`}</span>}>
      {!features && error ? <ErrorState error={error} onRetry={onRetry} /> : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {rows.map((r) => (
            <li key={r.label} style={{ borderBottom: `1px solid ${T.line}` }}>
              {features ? (
                <Link href={r.href} title={r.live ? undefined : r.why} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 46, color: r.live ? T.ink : T.mute }}>
                  <span role="img" aria-label={r.live ? 'Live' : r.why ?? 'Not available'} style={{ width: 24, height: 24, borderRadius: '50%', background: r.live ? T.greenBg : T.raise, color: r.live ? T.greenText : T.mute, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {r.live ? <Icon name="check" size={13} /> : '—'}
                  </span>
                  <span style={{ flex: 1, fontSize: 14.5 }}>{r.label}</span>
                </Link>
              ) : <div style={{ minHeight: 46, display: 'flex', alignItems: 'center' }}><Skeleton width="70%" /></div>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
