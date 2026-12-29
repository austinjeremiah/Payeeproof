import type { ReactNode } from 'react';
import { T } from '@/lib/theme';
import { Mono } from './Text';

export interface TimelineRow { key: string; time: string; color: string; label: string; detail: ReactNode; right?: ReactNode }
export const Timeline = ({ rows }: { rows: TimelineRow[] }) => (
  <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
    {rows.map((r, i) => (
      <li key={r.key} className="fadein" style={{ position: 'relative', display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 18px', padding: '8px 0 8px 26px' }}>
        {i < rows.length - 1 && <span style={{ position: 'absolute', left: 4, top: 20, bottom: -8, width: 1, background: T.line }} />}
        <span style={{ position: 'absolute', left: 0, top: 15, width: 9, height: 9, borderRadius: '50%', background: r.color }} />
        <Mono color={T.mute}>{r.time}</Mono><strong style={{ fontWeight: 600, flex: '0 0 150px' }}>{r.label}</strong>
        <span style={{ flex: '1 1 220px', color: T.soft, fontSize: 14.5 }}>{r.detail}</span>{r.right}
      </li>
    ))}
  </ol>
);
