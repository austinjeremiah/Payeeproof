'use client';
import Link from 'next/link';
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import { T } from '@/lib/theme';
import { Icon, type IconName } from './Icon';

const BASE: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 42, padding: '0 18px',
  borderRadius: 999, fontSize: 14, fontWeight: 500, whiteSpace: 'nowrap', boxSizing: 'border-box',
};
/** primary: ink pill · ghost: light grey pill · link: small grey pill · danger: red text · white: ghost on the page background */
const KIND = {
  primary: { background: T.ink, color: T.white, border: `1px solid ${T.ink}` },
  ghost: { background: T.raise, color: T.ink, border: '1px solid transparent' },
  white: { background: T.card, color: T.ink, border: '1px solid transparent' },
  link: { background: T.raise, color: T.ink, border: '1px solid transparent', padding: '0 14px', minHeight: 36, fontSize: 13 },
  danger: { background: 'transparent', color: T.redText, border: '1px solid transparent', padding: '0 12px' },
  disabled: { background: T.raise, color: T.mute, border: `1px solid ${T.line}` },
} satisfies Record<string, CSSProperties>;
export type ButtonKind = Exclude<keyof typeof KIND, 'disabled'>;
/** Compact size used inside tables and stat tiles. */
export const SMALL: CSSProperties = { minHeight: 36, padding: '0 12px', fontSize: 13.5 };

interface Common { kind?: ButtonKind; icon?: IconName; iconAfter?: IconName; style?: CSSProperties; children: ReactNode }
type Props = Common & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'style' | 'disabled'> & {
  /** Internal route or full external URL. Renders a link. */ href?: string;
  /** Shown on the button while it works; also disables it. */ busy?: string | null;
  /** Reason the action is unavailable. A string disables the button and becomes its tooltip. */ disabledReason?: string | null;
};

export function Button({ kind = 'primary', icon, iconAfter, href, busy, disabledReason, style, children, ...rest }: Props) {
  const off = Boolean(busy || disabledReason);
  const css = { ...BASE, ...KIND[kind], ...style, ...(off ? KIND.disabled : {}) };
  const inner = busy
    ? <><span className="spin" style={{ display: 'flex' }}><Icon name="refresh" /></span><span aria-live="polite">{busy}</span></>
    : <>{icon && <Icon name={icon} />}{children}{iconAfter && <Icon name={iconAfter} size={15} />}</>;
  if (href && !off) {
    return /^https?:/.test(href)
      ? <a href={href} target="_blank" rel="noreferrer" className="b" style={css}>{inner}</a>
      : <Link href={href} className="b" style={css}>{inner}</Link>;
  }
  return <button type="button" {...rest} disabled={off} title={disabledReason ?? rest.title} style={css}>{inner}</button>;
}

export function IconButton({ label, icon, size = 36, color = T.mute, style, ...rest }:
  { label: string; icon: IconName; size?: number; color?: string; style?: CSSProperties } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'style' | 'color'>) {
  return (
    <button type="button" aria-label={label} title={label} {...rest}
      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: size, height: size, padding: 0, borderRadius: '50%', border: 0, background: 'transparent', color, flex: 'none', ...style }}>
      <Icon name={icon} />
    </button>
  );
}
