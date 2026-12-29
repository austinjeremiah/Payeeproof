'use client';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui';
import { T } from '@/lib/theme';
import type { PayMode } from '@/types/api';

interface Option { mode: PayMode; title: string; body: string; off?: boolean }

export function PayMenu({ label, onSelect, confidentialOff }: {
  label: string; onSelect: (mode: PayMode) => void; /** why confidential payment is unavailable */ confidentialOff: string | null;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const items = () => [...(root.current?.querySelectorAll<HTMLButtonElement>('[data-item]:not(:disabled)') ?? [])];
  const trigger = () => root.current?.querySelector('button');

  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); trigger()?.focus(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const list = items(), at = list.indexOf(document.activeElement as HTMLButtonElement);
    list[(at + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
  };
  const select = (mode: PayMode) => { setOpen(false); trigger()?.focus(); onSelect(mode); };
  const options: Option[] = [
    { mode: 'public', title: 'Pay publicly', body: 'Amount visible on the ledger' },
    { mode: 'confidential', title: 'Pay confidentially', body: confidentialOff ?? 'Amount hidden, counterparties visible', off: Boolean(confidentialOff) },
  ];
  return (
    <div ref={root} onKeyDown={onKeyDown} style={{ position: 'relative', display: 'flex' }}
      onBlur={(e) => { if (e.relatedTarget && !root.current?.contains(e.relatedTarget)) setOpen(false); }}>
      <Button iconAfter="chev" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{label}</Button>
      {open && (
        <div className="pop" style={{ position: 'absolute', right: 0, top: 50, zIndex: 10, width: 'min(300px,calc(100vw - 32px))', background: T.card, borderRadius: 20, padding: 8, boxShadow: T.shadowMenu }}>
          {options.map((o) => (
            <button key={o.mode} data-item type="button" disabled={o.off} onClick={() => select(o.mode)}
              style={{ display: 'block', width: '100%', textAlign: 'left', whiteSpace: 'normal', background: 'none', border: 0, borderRadius: 15, color: o.off ? T.mute : T.ink, padding: 12 }}>
              <strong style={{ fontWeight: 600 }}>{o.title}</strong><br />
              <span style={{ fontSize: 13.5, color: T.mute }}>{o.body}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
