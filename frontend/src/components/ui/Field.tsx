import type { CSSProperties, ReactNode } from 'react';
import { T } from '@/lib/theme';

/** Shared style for inputs and selects. Set `background: T.card` when it sits on the page rather than in a card. */
export const INPUT: CSSProperties = {
  width: '100%', boxSizing: 'border-box', height: 46, padding: '0 15px', borderRadius: 15, border: '1.5px solid transparent',
  transition: 'border-color .3s,background-color .3s', background: T.bg, color: T.ink, fontSize: 14.5,
};
/** Pill select used in page headers. */
export const PILL_SELECT: CSSProperties = { ...INPUT, width: 170, height: 42, borderRadius: 999, background: T.card };

export const Field = ({ id, label, help, error, children }: { id: string; label: string; help?: ReactNode; error?: string | null; children: ReactNode }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
    <label htmlFor={id} style={{ fontSize: 14, fontWeight: 600 }}>{label}</label>{children}
    {error && <span role="alert" style={{ fontSize: 13, color: T.redText }}>{error}</span>}
    {help && <span style={{ fontSize: 13, color: T.mute }}>{help}</span>}
  </div>
);
