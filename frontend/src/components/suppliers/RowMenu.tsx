'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from '@/components/ui';
import { T } from '@/lib/theme';
import type { Supplier } from '@/types/api';
import { changeBlockedReason, suspendBlockedReason } from './shared';

const WIDTH = 236;
const ITEM: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, minHeight: 42, padding: '0 8px', borderRadius: 999, fontSize: 14, fontWeight: 500, whiteSpace: 'nowrap', background: 'none', border: 0, color: T.ink };

interface Props { supplier: Supplier; onChangeAddress: () => void; onSuspend: () => void; onReactivate: () => void }

/** Row actions. Portalled, because the table's horizontal scroll box would clip a popover. */
export function RowMenu({ supplier, onChangeAddress, onSuspend, onReactivate }: Props) {
  const [at, setAt] = useState<CSSProperties | null>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const open = at !== null;
  const reason = changeBlockedReason(supplier);
  const suspended = supplier.status === 'SUSPENDED';
  const statusReason = suspended ? null : suspendBlockedReason(supplier);

  const trigger = () => anchor.current?.querySelector('button');
  const close = () => setAt(null);
  /** Focus goes back to the button first, so a dialog opened next can return it there. */
  const closeToButton = () => { trigger()?.focus({ preventScroll: true }); close(); };
  const toggle = () => {
    if (open) return close();
    const r = anchor.current!.getBoundingClientRect();
    const right = Math.max(8, document.documentElement.clientWidth - r.right);
    const below = window.innerHeight - r.bottom > 180;
    setAt(below ? { right, top: r.bottom + 6 } : { right, bottom: window.innerHeight - r.top + 6 });
  };

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus({ preventScroll: true });
    const away = (e: Event) => { const n = e.target as Node; if (!menu.current?.contains(n) && !anchor.current?.contains(n)) setAt(null); };
    const gone = () => setAt(null);
    document.addEventListener('pointerdown', away);
    window.addEventListener('scroll', gone, true); window.addEventListener('resize', gone);
    return () => {
      document.removeEventListener('pointerdown', away);
      window.removeEventListener('scroll', gone, true); window.removeEventListener('resize', gone);
    };
  }, [open]);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeToButton(); return; }
    const items = [...menu.current!.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)')];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    items[(next + items.length) % items.length]?.focus();
  };

  return (
    <span ref={anchor} style={{ display: 'inline-flex' }}>
      <IconButton label="Row actions" icon="dots" aria-haspopup="menu" aria-expanded={open} onClick={toggle} />
      {at && createPortal(
        <div ref={menu} role="menu" aria-label={`Actions for ${supplier.legalName}`} onKeyDown={onKey} className="pop"
          style={{ position: 'fixed', ...at, zIndex: 30, width: WIDTH, boxSizing: 'border-box', background: T.card, borderRadius: 20, padding: 8, boxShadow: T.shadowMenu, display: 'flex', flexDirection: 'column', fontFamily: T.sans, textAlign: 'left' }}>
          <Link role="menuitem" href={`/suppliers/${supplier.supplierId}`} style={ITEM} onClick={close}>View details</Link>
          <button type="button" role="menuitem" disabled={Boolean(reason)} title={reason ?? undefined}
            style={reason ? { ...ITEM, color: T.mute } : ITEM}
            onClick={() => { closeToButton(); onChangeAddress(); }}>Change payout address</button>
          <span role="separator" style={{ height: 1, background: T.line, margin: '6px 8px' }} />
          <button type="button" role="menuitem" disabled={Boolean(statusReason)} title={statusReason ?? undefined}
            style={suspended ? ITEM : { ...ITEM, color: statusReason ? T.mute : T.redText }}
            onClick={() => { closeToButton(); (suspended ? onReactivate : onSuspend)(); }}>{suspended ? 'Reactivate supplier' : 'Suspend supplier'}</button>
        </div>, document.body)}
    </span>
  );
}
