'use client';
import type { ReactNode } from 'react';
import { T } from '@/lib/theme';
import { copyFor } from '@/lib/errors';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';

export const EmptyState = ({ icon = 'file', title, body, children }: { icon?: IconName; title: string; body?: string; children?: ReactNode }) => (
  <div style={{ padding: '56px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 10 }}>
    <span style={{ color: T.mute, display: 'flex' }}><Icon name={icon} size={32} /></span>
    <h2 style={{ margin: '8px 0 0', fontSize: 20, fontWeight: 600 }}>{title}</h2>
    {body && <p style={{ margin: '0 0 14px', color: T.mute, maxWidth: '44ch', textWrap: 'pretty' }}>{body}</p>}{children}
  </div>
);
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const c = copyFor(error);
  return (
    <div role="alert" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 14, padding: '18px 20px', borderRadius: 20, background: T.redBg }}>
      <div style={{ display: 'flex', gap: 12 }}><span style={{ color: T.redText, display: 'flex', marginTop: 2 }}><Icon name="warn" size={18} /></span><div><strong style={{ fontWeight: 600 }}>{c.title}</strong><div style={{ color: T.soft, fontSize: 14.5 }}>{c.body}</div></div></div>
      {onRetry && <Button kind="white" icon="refresh" onClick={onRetry}>Retry</Button>}
    </div>
  );
}
