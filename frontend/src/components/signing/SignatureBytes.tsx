import { Fragment } from 'react';
import { Icon, Mono } from '@/components/ui';
import { DEST_CHANGE_CONTEXT, destChangeParts, isStellarAddress, toHex } from '@/lib/address';
import { T } from '@/lib/theme';

/** Segment fill and hex colour for each part of the message, in message order. */
const LOOK = [
  { fill: '#E6E5E2', hex: T.ink }, { fill: T.raise, hex: T.soft },
  { fill: '#D9E4EA', hex: T.ink }, { fill: '#C5D7E1', hex: '#3F6274' },
  { fill: '#E6E5E2', hex: T.soft }, { fill: T.raise, hex: T.soft },
];
const LONG = 32;

function hex(bytes: Uint8Array) {
  const pairs = toHex(bytes).match(/../g) ?? [];
  return (pairs.length >= LONG ? [...pairs.slice(0, 8), '…', pairs[pairs.length - 1]] : pairs).join(' ');
}

/** "What gets signed": the exact destination-change message, rebuilt as the address is typed. */
export function SignatureBytes({ supplierId, destination, nonce }: { supplierId: string; destination: string; nonce: number }) {
  const parts = destChangeParts(supplierId, destination, nonce);
  const total = parts.reduce((n, p) => n + p.bytes.length, 0);
  const valid = isStellarAddress(destination);
  return (
    <details open style={{ background: T.bg, borderRadius: 20, padding: '0 16px' }}>
      <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', gap: 10, fontWeight: 600, fontSize: 14.5 }}>
        <Icon name="chev" size={15} />What gets signed
        <span style={{ marginLeft: 'auto', fontWeight: 400, color: T.mute, fontSize: 13.5 }}>{total} bytes</span>
      </summary>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {parts.map((p, i) => (
          <div key={p.label} style={{ flex: `${p.bytes.length >= LONG ? 3 : 1} 1 auto`, minWidth: 0, background: LOOK[i]?.fill, padding: '9px 10px', borderRadius: 11, boxSizing: 'border-box' }}>
            <div style={{ fontFamily: T.mono, fontSize: 12, color: T.ink, whiteSpace: 'nowrap' }}>{p.label}</div>
            <div style={{ fontSize: 12, color: T.soft }}>{p.bytes.length} B</div>
          </div>
        ))}
      </div>
      <div style={{ margin: '12px 0', fontFamily: T.mono, fontSize: 12, lineHeight: 1.75, color: T.soft, wordSpacing: '.25em', overflowWrap: 'anywhere' }}>
        {parts.map((p, i) => (
          <Fragment key={p.label}>
            {/* Until there is a valid address there are no bytes to show for it. */}
            <span style={{ color: LOOK[i]?.hex }}>{p.label === 'dest_commit' && !valid ? '?? … ??' : hex(p.bytes)}</span>{' '}
          </Fragment>
        ))}
      </div>
      <p style={{ margin: '0 0 14px', fontSize: 13, color: T.mute }}>
        Context <Mono color={T.ink} size={12.5}>{DEST_CHANGE_CONTEXT}</Mono> · {new TextEncoder().encode(DEST_CHANGE_CONTEXT).length} bytes
      </p>
    </details>
  );
}
