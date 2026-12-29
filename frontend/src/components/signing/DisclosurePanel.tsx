import { Fragment } from 'react';
import { Icon } from '@/components/ui';
import { T } from '@/lib/theme';

/** These statements must match the README word for word; do not soften or extend them. */
const FACTS = [
  ['Hidden', 'the transfer amount and both balances'],
  ['Visible', 'the sender and recipient addresses, by design. This is a compliance choice, not a gap.'],
  ['Proof', 'UltraHonk, keccak transcript. This release’s verifier accepts the non-zero-knowledge form, so we do not claim witness hiding.'],
  ['Status', 'the client SDK is unaudited. Testnet only.'],
] as const;

export function DisclosurePanel() {
  return (
    <details open style={{ background: T.bg, borderRadius: 20, padding: '0 16px' }}>
      <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', gap: 10, fontWeight: 600, fontSize: 14.5 }}>
        <Icon name="chev" size={15} />What this hides, and what it does not
      </summary>
      <dl style={{ margin: '0 0 14px', display: 'grid', gridTemplateColumns: '64px minmax(0,1fr)', gap: '8px 14px', fontSize: 14, color: T.soft }}>
        {FACTS.map(([term, fact]) => (
          <Fragment key={term}><dt style={{ color: T.mute }}>{term}</dt><dd style={{ margin: 0 }}>{fact}</dd></Fragment>
        ))}
      </dl>
    </details>
  );
}
