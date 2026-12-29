'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useConfig, useInvoices } from '@/hooks/queries';
import { T } from '@/lib/theme';
import type { Config } from '@/types/api';
import { Icon, type IconName } from '../ui/Icon';

interface Item { href: string; label: string; icon: IconName; section?: boolean; feature?: keyof Config['features'] }
export const NAV: Item[] = [
  { href: '/overview', label: 'Overview', icon: 'grid' },
  { href: '/suppliers', label: 'Suppliers', icon: 'bldg', section: true },
  { href: '/invoices', label: 'Invoices', icon: 'file' },
  { href: '/approvals', label: 'Approvals', icon: 'finger' },
  { href: '/treasury', label: 'Treasury', icon: 'bank', section: true, feature: 'treasury' },
  { href: '/agent', label: 'Agents', icon: 'bot', feature: 'agentPayments' },
  { href: '/reconciliation', label: 'Reconciliation', icon: 'scale', section: true },
  { href: '/audit', label: 'Audit trail', icon: 'scroll' },
];

export function Sidebar({ active }: { active?: string }) {
  const path = usePathname();
  const here = active ?? path;
  const features = useConfig().data?.features;
  const pending = useInvoices().data?.items.filter((i) => i.status === 'VERIFIED').length ?? 0;
  return (
    <nav aria-label="Main" style={{ fontFamily: T.sans, color: T.ink, padding: '14px 10px 14px 19px', display: 'flex', flexWrap: 'wrap', gap: 8, boxSizing: 'border-box' }}>
      {NAV.map(({ href, label, icon, section, feature }) => {
        const on = here === href || here.startsWith(`${href}/`), off = Boolean(feature && features && !features[feature]);
        const badge = href === '/approvals' && pending > 0;
        const text = off ? `${label} · Not available` : label;
        return (
          <Link key={href} href={href} className={`nv b${section ? ' sec' : ''}`} aria-label={badge ? `${label}, ${pending} waiting` : text} aria-current={on ? 'page' : undefined} aria-disabled={off || undefined} tabIndex={off ? -1 : undefined}
            onClick={off ? (e) => e.preventDefault() : undefined}
            style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', width: 46, height: 46, borderRadius: '50%', flex: 'none', color: on ? T.white : off ? T.faint : T.ink, background: on ? T.ink : T.card, cursor: off ? 'not-allowed' : undefined }}>
            <Icon name={icon} size={18} />
            {badge && <span aria-hidden="true" style={{ position: 'absolute', right: -3, top: -3, minWidth: 19, height: 19, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 999, background: T.count, color: '#2B1B00', fontSize: 11.5, fontWeight: 600 }}>{pending}</span>}
            <span className="lb" aria-hidden="true" style={{ position: 'absolute', left: 54, top: 6, height: 34, display: 'flex', alignItems: 'center', padding: '0 14px', borderRadius: 999, background: T.ink, color: T.white, fontSize: 13, whiteSpace: 'nowrap' }}>{text}</span>
          </Link>
        );
      })}
    </nav>
  );
}
