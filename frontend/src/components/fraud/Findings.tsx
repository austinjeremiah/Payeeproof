import { Card, Icon, Mono, SeverityBadge } from '@/components/ui';
import { shortAddr } from '@/lib/format';
import { T } from '@/lib/theme';
import type { FraudFinding } from '@/types/api';
import { bySeverity, FINDING_TITLE, readable } from './codes';

/** Addresses and hashes are cut down; sentences are left alone. */
const compact = (v: string) => (v.length > 20 && !/\s/.test(v) ? shortAddr(v) : v || '—');

function Finding({ finding: f }: { finding: FraudFinding }) {
  const block = f.severity === 'BLOCK';
  return (
    <details open>
      <summary style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px', minHeight: 48 }}>
        <SeverityBadge severity={f.severity} />
        <strong style={{ fontWeight: 600 }}>{FINDING_TITLE[f.code] ?? f.code}</strong>
        <span style={{ marginLeft: 'auto', display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 10, minWidth: 0 }}>
          <Mono color={block ? T.greenText : T.mute}>{compact(readable(f, f.expected))}</Mono>
          <span role="img" aria-label="expected, but observed">→</span>
          <Mono color={block ? T.redText : T.ink}>{compact(readable(f, f.observed))}</Mono>
          <Icon name="chev" size={15} color={T.mute} />
        </span>
      </summary>
      <p style={{ margin: '6px 0 10px', maxWidth: '78ch', color: T.soft, textWrap: 'pretty' }}>{f.detail}</p>
    </details>
  );
}

export function Findings({ findings }: { findings: FraudFinding[] }) {
  return (
    <Card order={3} title="All findings" pad="4px 22px 18px">
      {findings.length
        ? bySeverity(findings).map((f) => <Finding key={f.findingId} finding={f} />)
        : <p style={{ margin: 0, display: 'flex', gap: 10, alignItems: 'center', minHeight: 40 }}>No findings. All seven checks passed.</p>}
    </Card>
  );
}
