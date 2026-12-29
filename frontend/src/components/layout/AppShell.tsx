'use client';
import type { ReactNode } from 'react';
import { T } from '@/lib/theme';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';

/** `active` overrides the highlighted nav item (used by the landing preview, where the URL is `/`). */
export function AppShell({ children, active }: { children: ReactNode; active?: string }) {
  return (
    <div style={{ position: 'relative', overflowX: 'clip', minHeight: '100vh', background: T.bg, color: T.ink, fontFamily: T.sans, fontSize: 15, lineHeight: 1.5 }}>
      <Topbar />
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'stretch' }}>
        <div style={{ flex: '1 1 84px', boxSizing: 'border-box', position: 'relative', zIndex: 6 }}><Sidebar active={active} /></div>
        <main style={{ flex: '999 1 560px', minWidth: 0, boxSizing: 'border-box', padding: '14px clamp(16px,2.2vw,30px) 48px clamp(16px,1vw,14px)' }}>
          <div style={{ maxWidth: 1400, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>{children}</div>
        </main>
      </div>
    </div>
  );
}
