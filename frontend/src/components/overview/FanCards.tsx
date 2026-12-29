import Link from 'next/link';
import { Dot, Skeleton } from '@/components/ui';
import { useSigner } from '@/hooks/signer';
import { T } from '@/lib/theme';
import type { Invoice } from '@/types/api';

const sheen = (a: string, b: string, c: string) => `linear-gradient(135deg,${a} 0%,#FBFBFA 38%,${b} 56%,#FAFAF9 70%,${c} 100%)`;
// Outer cards are shortest and animate in last; the middle one is the point of the product.
const LOOK = [
  { height: 176, delay: 260, z: 0, fill: sheen('#E3ECEF', '#DDE8EC', '#EEF2F2') },
  { height: 214, delay: 130, z: 1, fill: sheen('#F3EEF5', '#F7EBDD', '#EAE6F2') },
  { height: 258, delay: 0, z: 2, fill: T.rose },
  { height: 214, delay: 130, z: 1, fill: sheen('#E8EBF8', '#EFE9F3', '#E4E9F6') },
  { height: 176, delay: 260, z: 0, fill: sheen('#EBF1EA', '#E1EBE2', '#F0F3EE') },
];

export function FanCards({ invoices, blockedHref }: { invoices: Invoice[] | undefined; blockedHref: string }) {
  const signer = useSigner();
  const count = (keep: (i: Invoice) => boolean) => invoices?.filter(keep).length;
  const blocked = count((i) => i.status === 'BLOCKED');
  const steps = [
    { title: 'Upload', value: invoices?.length, line: 'PDFs and images received', href: '/invoices?upload=1' },
    { title: 'Extract', value: count((i) => i.status !== 'UPLOADED' && i.status !== 'EXTRACTION_FAILED'), line: 'Fields read from each document', href: '/invoices' },
    { title: 'Screen', value: blocked, unit: 'blocked', line: 'Blocks any address the supplier never signed for', href: blockedHref },
    { title: 'Approve', value: count((i) => i.status === 'VERIFIED'), line: signer.line, href: '/approvals' },
    { title: 'Settle', value: count((i) => i.status === 'SETTLED'), line: 'Paid in USDC on Stellar', href: '/invoices?tab=settled' },
  ];
  return (
    <div style={{ overflowX: 'auto', margin: '-26px 0 -46px', padding: '44px 0 0' }}>
      <ol aria-label="How PAYEEPROOF protects a payment" style={{ listStyle: 'none', margin: '0 auto', padding: '0 10px', display: 'flex', alignItems: 'flex-end', width: '94%', minWidth: 860, boxSizing: 'border-box' }}>
        {steps.map((s, i) => {
          const look = LOOK[i], mid = i === 2, side = i > 2 ? 'flex-end' : 'flex-start';
          return (
            <li key={s.title} className="fan" style={{ flex: `${mid ? 1.32 : 1} 1 0`, minWidth: 0, margin: '0 -9px', position: 'relative', zIndex: look.z, animationDelay: `${look.delay}ms` }}>
              <Link href={s.href} style={{ display: 'flex', flexDirection: 'column', alignItems: side, textAlign: i > 2 ? 'right' : 'left', gap: 5, height: look.height, boxSizing: 'border-box', padding: '20px 24px', borderRadius: '26px 26px 0 0', border: '2px solid rgba(255,255,255,.9)', borderBottom: 0, color: T.ink, background: look.fill, boxShadow: '0 -18px 50px -20px rgba(60,55,45,.20)' }}>
                <span style={{ fontSize: mid ? 19 : 17, fontWeight: 500 }}>{s.title}</span>
                <span style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                  <Dot size={mid ? 48 : 40}>{s.value ?? <Skeleton width={mid ? 72 : 48} height={mid ? 40 : 34} />}</Dot>
                  {s.unit && <span style={{ fontSize: 17, color: '#7A1C33' }}>{s.unit}</span>}
                </span>
                <span style={{ fontSize: 13.5, color: mid ? '#7A1C33' : T.mute, textWrap: 'pretty' }}>{s.line}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
