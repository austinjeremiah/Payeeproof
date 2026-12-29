'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { T } from '@/lib/theme';
import { IconButton } from './Button';

const FOCUSABLE = 'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),summary,[tabindex="0"]';
/** Open dialogs, topmost last. Only the topmost answers the keyboard. */
const stack: HTMLElement[] = [];

/** Escape to close, focus kept inside, focus returned on close, page behind not scrollable. */
function useModal(onClose: () => void) {
  const ref = useRef<HTMLElement>(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const el = ref.current!, before = document.activeElement as HTMLElement | null;
    const target = el.querySelector<HTMLElement>('[data-autofocus]') ?? el;
    target.focus({ preventScroll: true });
    stack.push(el);
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (stack.at(-1) !== el || e.defaultPrevented) return;
      if (e.key === 'Escape') { e.preventDefault(); close.current(); return; }
      if (e.key !== 'Tab') return;
      const f = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      if (!f.length) { e.preventDefault(); return; }
      const first = f[0], last = f[f.length - 1], at = document.activeElement;
      // A focused button that turns busy drops focus to <body>: bring it back inside.
      if (!el.contains(at)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; }
      if (e.shiftKey && (at === first || at === el)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    };
    // Listening on the document keeps Escape and Tab working when focus is lost.
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); stack.splice(stack.indexOf(el), 1); if (!stack.length) document.body.style.overflow = ''; before?.focus?.({ preventScroll: true }); };
  }, []);
  return ref;
}
const FONT = { color: T.ink, fontFamily: T.sans, fontSize: 15, lineHeight: 1.5 } as const;
const VEIL = { ...FONT, position: 'fixed', inset: 0, zIndex: 40, background: 'rgba(70,67,63,.30)', backdropFilter: 'blur(8px)', overflowY: 'auto' } as const;
const H2 = { margin: 0, fontSize: 23, fontWeight: 500, letterSpacing: '-.015em' } as const;
interface Props { title: string; onClose: () => void; children: ReactNode; foot?: ReactNode; width?: number; /** true while something irreversible runs: the dialog cannot be closed */ locked?: boolean }

/** Centred modal. Mount it only while open. */
export function Dialog({ title, onClose: close, children, foot, width = 560, locked = false }: Props) {
  const onClose = locked ? () => {} : close;
  const ref = useModal(onClose);
  return createPortal(
    <div className="fadein" style={{ ...VEIL, padding: '88px 16px 40px', boxSizing: 'border-box' }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="pop" style={{ width: `min(${width}px,100%)`, margin: '0 auto', boxSizing: 'border-box', background: T.card, borderRadius: 28, boxShadow: '0 24px 64px rgba(40,36,30,.16)', outline: 'none' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '18px 16px 0 24px' }}><h2 style={H2}>{title}</h2><IconButton label="Close" icon="x" disabled={locked} onClick={onClose} /></div>
        <div style={{ padding: '12px 24px 22px', display: 'flex', flexDirection: 'column', gap: 18 }}>{children}</div>
        {foot && <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: 10, padding: '4px 24px 24px' }}>{foot}</div>}
      </section>
    </div>, document.body);
}
/** Panel that slides in from the right. */
export function Sheet({ title, onClose, children, foot, width = 480 }: Props) {
  const ref = useModal(onClose);
  return createPortal(
    <div className="fadein" style={{ ...VEIL, display: 'flex', overflowX: 'hidden' }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="slide" style={{ marginLeft: 'auto', width: `min(${width}px,100%)`, minHeight: '100%', height: 'max-content', boxSizing: 'border-box', background: T.card, borderRadius: '32px 0 0 32px', padding: 28, display: 'flex', flexDirection: 'column', gap: 18, outline: 'none' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}><h2 style={H2}>{title}</h2><IconButton label="Close" icon="x" onClick={onClose} /></div>
        {children}{foot}
      </section>
    </div>, document.body);
}
