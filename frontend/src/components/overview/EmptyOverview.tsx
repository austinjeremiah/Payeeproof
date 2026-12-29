'use client';
import type { CSSProperties } from 'react';
import { Button, enter, Icon } from '@/components/ui';
import { useSigner } from '@/hooks/signer';
import { useWallet } from '@/hooks/wallet';
import { T } from '@/lib/theme';
import { useUi } from '@/lib/ui-store';

const BOX: CSSProperties = { background: T.card, borderRadius: 26, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 10 };

export function EmptyOverview() {
  const ui = useUi();
  const wallet = useWallet(), signer = useSigner();
  return (
    <>
      <section className="rise" style={{ ...enter(1), ...BOX, padding: '80px 24px' }}>
        <span style={{ color: T.mute, display: 'flex' }}><Icon name="file" size={36} /></span>
        <h2 style={{ margin: '8px 0 0', fontSize: 20, fontWeight: 600 }}>No invoices yet</h2>
        <p style={{ margin: '0 0 14px', color: T.mute, maxWidth: '38ch', textWrap: 'pretty' }}>Upload a supplier invoice to see the screening pipeline run.</p>
        <Button icon="up" href="/invoices?upload=1">Upload invoice</Button>
        <Button kind="link" onClick={() => ui.setDemoOpen(true)}>Run the demo</Button>
      </section>
      {wallet.ready && !wallet.address && (
        <section className="rise" style={{ ...enter(2), ...BOX, padding: '40px 24px' }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>{signer.offer.title}</h2>
          <p style={{ margin: '0 0 10px', color: T.mute, maxWidth: '52ch' }}>{signer.offer.body}</p>
          <Button icon={signer.icon} busy={wallet.busy ? signer.waiting : null} onClick={() => void wallet.connect()}>{signer.connect}</Button>
          <Button kind="link" onClick={() => ui.setWhatIsOpen(true)}>What is a smart account?</Button>
        </section>
      )}
    </>
  );
}
