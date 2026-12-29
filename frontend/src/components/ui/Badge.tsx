import { T } from '@/lib/theme';
import type { InvoiceStatus, Severity, SupplierStatus } from '@/types/api';

type Tone = 'grey' | 'green' | 'red' | 'blocked' | 'ink' | 'amber';
const TONE: Record<Tone, { background: string; color: string; boxShadow?: string }> = {
  grey: { background: T.raise, color: T.mute }, green: { background: T.greenBg, color: T.greenText },
  red: { background: T.redBg, color: T.redText }, blocked: { background: T.redBg, color: '#96203A', boxShadow: `0 0 0 1.5px ${T.red}` },
  ink: { background: 'rgba(20,17,15,.07)', color: T.ink }, amber: { background: T.amberBg, color: T.amberText },
};
export function Badge({ tone, title, children }: { tone: Tone; title?: string; children: string }) {
  return (
    <span title={title} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '6px 12px', borderRadius: 999, fontSize: 12.5, fontWeight: 500, lineHeight: 1.2, whiteSpace: 'nowrap', ...TONE[tone] }}>
      {tone === 'blocked' && <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'currentColor' }} />}
      {children}
    </span>
  );
}

const STATUS: Record<InvoiceStatus | SupplierStatus, [string, Tone]> = {
  UPLOADED: ['Uploaded', 'grey'], EXTRACTED: ['Extracted', 'grey'], EXTRACTION_FAILED: ['Extraction failed', 'red'],
  VERIFIED: ['Verified', 'green'], BLOCKED: ['Blocked', 'blocked'], APPROVED: ['Approved', 'ink'],
  SETTLED: ['Settled', 'green'], SETTLEMENT_FAILED: ['Settlement failed', 'red'],
  ACTIVE: ['Active', 'green'], PENDING: ['Pending', 'amber'], SUSPENDED: ['Suspended', 'grey'],
};
/** The only way a status is drawn anywhere in the app. */
export function StatusBadge({ status }: { status: InvoiceStatus | SupplierStatus }) {
  const [label, tone] = STATUS[status];
  return <Badge tone={tone}>{label}</Badge>;
}
export function SeverityBadge({ severity }: { severity: Severity }) {
  const [label, tone] = ({ BLOCK: ['Block', 'blocked'], WARN: ['Warn', 'amber'], INFO: ['Info', 'grey'] } as const)[severity];
  return <Badge tone={tone}>{label}</Badge>;
}
export const PqBadge = ({ hasKey }: { hasKey: boolean }) => hasKey
  ? <Badge tone="ink" title="Payout address protected by an ML-DSA-65 post-quantum key.">PQ</Badge>
  : <Badge tone="amber" title="No ML-DSA-65 key on file. Address changes cannot be verified.">No key</Badge>;
