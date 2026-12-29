import type { ReactNode } from 'react';
import { T } from '@/lib/theme';
import { enter } from './Card';
import { Dot } from './Text';

/** Four stats sit in one row or two by two, never three and one (`.strip` in globals.css). */
export const StatStrip = ({ children, order }: { children: ReactNode; order?: number }) => (
  <section aria-label="Summary" className="rise strip" style={{ ...enter(order), position: 'relative', zIndex: 2, background: T.card, borderRadius: 26, overflow: 'hidden' }}><div>{children}</div></section>
);
const EDGE = `1px 0 0 ${T.line},0 1px 0 ${T.line}`;

export const Stat = ({ label, value, sub, subColor = T.mute, big, spark }: { label: string; value: ReactNode; sub?: ReactNode; subColor?: string; big?: boolean; spark?: ReactNode }) => (
  <div style={{ flex: big ? '1.5 1 270px' : '1 1 170px', padding: '22px 24px', boxSizing: 'border-box', boxShadow: EDGE, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <span style={{ fontSize: 14, color: T.mute }}>{label}</span><Dot>{value}</Dot>{sub && <span style={{ fontSize: 13, color: subColor }}>{sub}</span>}
    </div>{spark}
  </div>
);
/** Treasury variant: unit beside the number, an action underneath. */
export const StatAction = ({ label, value, unit, children }: { label: string; value: ReactNode; unit?: string; children?: ReactNode }) => (
  <div style={{ flex: '1 1 240px', padding: '20px 24px', boxSizing: 'border-box', boxShadow: EDGE, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
    <span style={{ fontSize: 14, color: T.mute }}>{label}</span>
    <span style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}><Dot>{value}</Dot><span style={{ fontSize: 14, color: T.mute }}>{unit}</span></span>{children}
  </div>
);
/** One dot per item; blocked ones are large and red. */
export const DotRow = ({ dots }: { dots: { r: number; color: string }[] }) => (
  <svg aria-hidden="true" width="112" height="30" viewBox="0 0 112 30" style={{ flex: 'none' }}>
    <path d="M4 15H108" stroke="#E0DFDC" />
    {dots.map((d, i) => <circle key={i} cx={Math.round(8 + (i * 96) / Math.max(dots.length - 1, 1))} cy="15" r={d.r} fill={d.color} />)}
  </svg>
);
