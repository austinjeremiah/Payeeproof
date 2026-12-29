import type { CSSProperties, ReactNode } from 'react';
import { T } from '@/lib/theme';
import { Icon, type IconName } from './Icon';

/** `order` staggers the entrance animation: 1 for the first block on the page, 2 for the next… */
export const enter = (order = 1): CSSProperties => ({ animationDelay: `${Math.min(order, 9) * 70}ms` });

export function Card({ title, right, foot, children, style, pad = '8px 22px 22px', order }:
  { title: string; right?: ReactNode; foot?: ReactNode; children: ReactNode; style?: CSSProperties; pad?: string; order?: number }) {
  return (
    <section className="rise" style={{ ...enter(order), background: T.card, borderRadius: 24, minWidth: 0, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', ...style }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 64, boxSizing: 'border-box', padding: '12px 22px 6px' }}>
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 500 }}>{title}</h2>{right}
      </div>
      <div style={{ padding: pad, flex: 1, minWidth: 0 }}>{children}</div>
      {foot && <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '4px 22px 20px' }}>{foot}</div>}
    </section>
  );
}
/** White rounded panel that holds a full-width table. */
export const Panel = ({ children, order, style }: { children: ReactNode; order?: number; style?: CSSProperties }) =>
  <section className="rise" style={{ ...enter(order), background: T.card, borderRadius: 24, padding: '6px 10px', ...style }}>{children}</section>;

export const DefList = ({ rows }: { rows: [label: ReactNode, value: ReactNode][] }) => (
  <dl style={{ margin: 0 }}>
    {rows.map(([k, v], i) => (
      <div key={i} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 16px', minHeight: 42, borderBottom: `1px solid ${T.line}` }}>
        <dt style={{ flex: '0 0 128px', color: T.mute, fontSize: 14 }}>{k}</dt>
        <dd style={{ margin: 0, flex: '1 1 180px', minWidth: 0, fontSize: 14.5 }}>{v}</dd>
      </div>
    ))}
  </dl>
);

/** Amber (or toned) bar with an icon. */
export const Note = ({ children, icon = 'warn', color = T.amberText, background = T.sand, right }: { children: ReactNode; icon?: IconName; color?: string; background?: string; right?: ReactNode }) => (
  <div className="sheen" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderRadius: 22, background }}>
    <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flex: '1 1 320px', minWidth: 0 }}>
      <span style={{ color, marginTop: 3, display: 'flex' }}><Icon name={icon} size={18} /></span><div style={{ minWidth: 0 }}>{children}</div>
    </div>{right}
  </div>
);

export function PageHeader({ title, sub, cta, crumbs, badges }: { title: ReactNode; sub: ReactNode; cta?: ReactNode; crumbs?: ReactNode; badges?: ReactNode }) {
  return (
    <div className="rise" style={{ position: 'relative', zIndex: 5 }}>
      {crumbs && <nav aria-label="Breadcrumb" style={{ fontSize: 14, color: T.mute, marginBottom: 10, display: 'flex', gap: 8 }}>{crumbs}</nav>}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}><h1 style={{ margin: 0, fontSize: 36, lineHeight: 1.15, fontWeight: 400, letterSpacing: '-.025em' }}>{title}</h1>{badges}</div>
          <p style={{ margin: '6px 0 0', color: T.mute, fontSize: 15 }}>{sub}</p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>{cta}</div>
      </div>
    </div>
  );
}
