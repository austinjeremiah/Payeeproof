'use client';
import { create } from 'zustand';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { T } from '@/lib/theme';
import { copyFor } from '@/lib/errors';

interface ToastItem { id: number; title: string; body?: ReactNode; action?: { label: string; href?: string; onClick?: () => void }; tone?: 'plain' | 'error' }
const useToasts = create<{ items: ToastItem[] }>(() => ({ items: [] }));
let next = 1;
const dismiss = (id: number) => useToasts.setState((s) => ({ items: s.items.filter((t) => t.id !== id) }));

export function toast(title: string, o: Omit<ToastItem, 'id' | 'title'> = {}) {
  const id = next++;
  useToasts.setState((s) => ({ items: [...s.items.slice(-2), { id, title, ...o }] }));
  setTimeout(() => dismiss(id), o.body || o.action ? 6000 : 1800);
}
export function toastError(e: unknown) { const c = copyFor(e); toast(c.title, { body: c.body, tone: 'error' }); }
export async function copyText(value: string, message = 'Copied') {
  try { await navigator.clipboard.writeText(value); toast(message); } catch { toast('Copy failed', { body: 'Your browser blocked clipboard access.', tone: 'error' }); }
}

export function Toaster() {
  const items = useToasts((s) => s.items);
  return (
    <div role="status" aria-live="polite" style={{ position: 'fixed', right: 24, bottom: 24, zIndex: 60, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 10, maxWidth: 'calc(100vw - 48px)', pointerEvents: 'none' }}>
      {items.map((t) => {
        const link = { color: T.ink, fontWeight: 600, fontSize: 14, background: 'none', border: 0, padding: 0, textDecoration: 'underline', textUnderlineOffset: 3 } as const;
        return (
          <div key={t.id} className="pop" style={{ pointerEvents: 'auto', background: t.tone === 'error' ? T.redBg : T.raise, borderRadius: t.body ? 20 : 999, padding: '12px 20px', boxShadow: '0 12px 32px rgba(40,36,30,.16)', fontSize: 14, fontFamily: T.sans, color: T.ink, display: 'flex', alignItems: 'center', gap: 16, maxWidth: 420 }}>
            <div>{t.body ? <strong style={{ fontWeight: 600 }}>{t.title}</strong> : t.title}{t.body && <div style={{ color: T.soft, marginTop: 2 }}>{t.body}</div>}</div>
            {t.action && (t.action.href
              ? <Link href={t.action.href} onClick={() => dismiss(t.id)} style={link}>{t.action.label}</Link>
              : <button type="button" onClick={() => { t.action?.onClick?.(); dismiss(t.id); }} style={link}>{t.action.label}</button>)}
          </div>
        );
      })}
    </div>
  );
}
