'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useConfig, useHealth } from '@/hooks/queries';
import { useSigner } from '@/hooks/signer';
import { useWallet } from '@/hooks/wallet';
import { env } from '@/lib/env';
import { explorerAccount, shortWallet } from '@/lib/format';
import { T } from '@/lib/theme';
import { useUi } from '@/lib/ui-store';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Mono } from '../ui/Text';
import { copyText } from '../ui/Toast';

function NetworkBadge() {
  const { data, isError, isPending } = useHealth();
  const [color, text] = isError ? [T.red, 'API unreachable.'] : isPending ? [T.faint, 'Checking the API…'] : data?.status === 'healthy' ? [T.green, 'API and chain healthy.'] : [T.amber, 'API or chain degraded.'];
  return (
    <span title={`${data?.protocol ? `Protocol ${data.protocol}. ` : ''}${text}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, color: T.ink, padding: '0 16px', height: 42, borderRadius: 999, background: T.card }}>
      <span role="img" aria-label={text} style={{ width: 8, height: 8, borderRadius: '50%', background: color, transition: 'background-color .3s' }} />Testnet
    </span>
  );
}

const ITEM = { display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-start', gap: 8, minHeight: 42, padding: '0 8px', borderRadius: 999, fontSize: 14, fontWeight: 500, whiteSpace: 'nowrap', boxSizing: 'border-box', background: 'none', border: 0, color: T.ink } as const;

function WalletChip() {
  const w = useWallet(), signer = useSigner();
  const base = useConfig().data?.network.explorerBase ?? env.explorerBase;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', away);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', away); };
  }, [open]);
  if (!w.ready) return null;
  if (!w.address) return <Button icon={signer.icon} busy={w.busy ? signer.waiting : null} onClick={() => void w.connect()}>{signer.connect}</Button>;
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" aria-label={`Wallet ${shortWallet(w.address)}`} aria-expanded={open} onClick={() => setOpen(!open)}
        style={{ ...ITEM, justifyContent: 'center', padding: '0 14px', background: T.card, border: '1px solid transparent' }}>
        <Icon name={signer.icon} size={17} color={T.ink} /><Mono>{shortWallet(w.address)}</Mono><Icon name="chev" size={14} color={T.mute} />
      </button>
      {open && (
        <div className="pop" style={{ position: 'absolute', right: 0, top: 50, zIndex: 30, width: 236, background: T.card, borderRadius: 20, padding: 8, boxShadow: T.shadowMenu, display: 'flex', flexDirection: 'column', alignItems: 'stretch' }}>
          <p style={{ margin: '4px 8px 8px', fontSize: 13, color: T.mute }}>Testnet · demo wallet</p>
          <button type="button" style={ITEM} onClick={() => { void copyText(w.address!, 'Address copied'); setOpen(false); }}>Copy address</button>
          <a href={explorerAccount(base, w.address)} target="_blank" rel="noreferrer" style={ITEM} onClick={() => setOpen(false)}>View on explorer</a>
          <button type="button" style={ITEM} onClick={() => { setOpen(false); void w.disconnect(); }}>Disconnect</button>
        </div>
      )}
    </div>
  );
}

export function Topbar() {
  const openDemo = useUi((s) => s.setDemoOpen);
  const copilotOpen = useUi((s) => s.copilotOpen);
  const setCopilot = useUi((s) => s.setCopilotOpen);
  return (
    <header style={{ fontFamily: T.sans, color: T.ink, background: T.bg, minHeight: 84, boxSizing: 'border-box', padding: '16px 26px 12px 20px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px 16px', position: 'relative', zIndex: 7 }}>
      <Link href="/" aria-label="PAYEEPROOF, home" style={{ color: T.ink, display: 'flex', alignItems: 'center', gap: 14, fontSize: 17, fontWeight: 600, letterSpacing: '.01em' }}>
        <span style={{ width: 44, height: 44, borderRadius: '50%', background: T.ink, color: T.white, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="shield" size={20} /></span>
        <span>PAYEE<span style={{ fontWeight: 400, color: T.mute }}>PROOF</span></span>
      </Link>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
        <Button kind="white" icon="play" onClick={() => openDemo(true)}>Run demo</Button>
        <Button kind={copilotOpen ? 'primary' : 'white'} icon="bot" aria-expanded={copilotOpen} onClick={() => setCopilot(!copilotOpen)}>Copilot</Button>
        <NetworkBadge /><WalletChip />
      </div>
    </header>
  );
}
