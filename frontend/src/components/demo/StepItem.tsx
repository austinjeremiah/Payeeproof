import type { CSSProperties, ReactNode } from 'react';
import { Icon, TxLink } from '@/components/ui';
import { T } from '@/lib/theme';
import type { Step } from './useDemoScript';

const MARK: CSSProperties = { width: 26, height: 26, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, flex: 'none', boxSizing: 'border-box' };
export type StepState = 'done' | 'now' | 'next';

export function StepItem({ n, step, state, children }: { n: number; step: Step; state: StepState; children?: ReactNode }) {
  return (
    <li aria-current={state === 'now' ? 'step' : undefined} style={{ display: 'flex', gap: 14, padding: 12, ...(state === 'now' ? { background: T.raise, borderRadius: 20 } : {}) }}>
      {state === 'done' && <span style={{ ...MARK, background: T.raise, color: T.ink }}><Icon name="check" size={14} /></span>}
      {state === 'now' && <span style={{ ...MARK, background: T.ink, color: T.white, fontWeight: 700 }}>{n}</span>}
      {state === 'next' && <span style={{ ...MARK, border: `1px solid ${T.faint}`, color: T.mute }}>{n}</span>}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
          <strong style={{ fontWeight: 600, color: state === 'next' ? T.mute : T.ink }}>{step.title}</strong>
          {state === 'done' && <span style={{ fontSize: 13, color: T.mute }}>Done</span>}
        </div>
        {step.note && state !== 'next' && <p style={{ margin: '2px 0 0', fontSize: 13.5, color: T.mute }}>{step.note}</p>}
        {state === 'done' && step.txHash && <div style={{ marginTop: 4 }}><TxLink hash={step.txHash} /></div>}
        {children}
      </div>
    </li>
  );
}
