'use client';
import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { T } from '@/lib/theme';
import { useConfig } from '@/hooks/queries';
import { env } from '@/lib/env';
import { explorerTx, formatAmount, shortAddr, shortTx } from '@/lib/format';
import { IconButton } from './Button';
import { Icon } from './Icon';
import { copyText } from './Toast';

export const Mono = ({ children, color = 'inherit', size = 13, style }: { children: ReactNode; color?: string; size?: number; style?: CSSProperties }) =>
  <span style={{ fontFamily: T.mono, fontSize: size, color, ...style }}>{children}</span>;

/** Dot-matrix headline number. */
export const Dot = ({ children, color = T.ink, size = 40 }: { children: ReactNode; color?: string; size?: number }) =>
  <span style={{ fontFamily: T.dot, fontSize: size, lineHeight: 1.1, fontWeight: 700, letterSpacing: '-.05em', color, whiteSpace: 'nowrap' }}>{children}</span>;

/** "5,000.00 USDC" with aligned digits. The only way money is drawn in tables and lists. */
export const Amount = ({ minor, currency = 'USDC' }: { minor: string | bigint | null | undefined; currency?: string | null }) =>
  minor === null || minor === undefined ? <>—</> : (
    <><span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{formatAmount(minor)}</span>{' '}<span style={{ color: T.mute, fontSize: 13 }}>{currency ?? 'USDC'}</span></>
  );

/** Truncated value with a copy button that always copies the full value. */
export const CopyField = ({ value, color = T.ink, size = 13, short = shortAddr }: { value: string; color?: string; size?: number; short?: (v: string) => string }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, whiteSpace: 'nowrap' }}>
    <Mono color={color} size={size}>{short(value)}</Mono>
    <IconButton label="Copy full value" icon="copy" size={28} onClick={() => copyText(value)} />
  </span>
);

export const useExplorerBase = () => useConfig().data?.network.explorerBase ?? env.explorerBase;
export function TxLink({ hash }: { hash: string | null | undefined }) {
  const base = useExplorerBase();
  if (!hash) return <>—</>;
  return (
    <a href={explorerTx(base, hash)} target="_blank" rel="noreferrer" aria-label={`Transaction ${shortTx(hash)} on Stellar Expert`}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: T.ink, fontFamily: T.mono, fontSize: 13, whiteSpace: 'nowrap' }}>
      {shortTx(hash)}<Icon name="ext" size={13} />
    </a>
  );
}

/** A full 56-character address in groups of four. Pass `against` to mark every group that differs from it. */
export function FullAddress({ value, tone = 'ink', against }: { value: string; tone?: 'ink' | 'good'; against?: string | null }) {
  const groups = value.match(/.{1,4}/g) ?? [];
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 5px', fontFamily: T.mono, fontSize: 16.5, fontWeight: 500, lineHeight: 1.4 }}>
      {groups.map((g, i) => {
        const bad = against != null && against.slice(i * 4, i * 4 + 4) !== g;
        return bad
          ? <span key={i} className="mk" style={{ animationDelay: `${500 + i * 88}ms`, padding: '2px 5px', borderRadius: 7, background: '#F7D3D9', color: '#8E1F36' }}>{g}</span>
          : <span key={i} style={{ padding: '2px 4px', color: tone === 'good' ? T.greenText : T.ink }}>{g}</span>;
      })}
    </div>
  );
}
/** "GDEM OGOO …": the whole address on one wrapping line. */
export const spacedAddress = (v: string) => (v.match(/.{1,4}/g) ?? []).map((g, i) => <Fragment key={i}>{i > 0 && ' '}{g}</Fragment>);
