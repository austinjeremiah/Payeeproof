import type { ReactNode } from 'react';
import { Button, Sheet } from '@/components/ui';
import { useSigner } from '@/hooks/signer';
import { T } from '@/lib/theme';

function Option({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <div style={{ borderRadius: 20, padding: 20, background: T.bg }}>
      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{title}</h3>
      <p style={{ margin: '6px 0 14px', color: T.soft, fontSize: 14.5, textWrap: 'pretty' }}>{body}</p>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>{children}</div>
    </div>
  );
}

export function ResolveSheet({ unregistered, changeReason, rescreenReason, onClose, onChange, onReject, onRescreen }: {
  /** no registered supplier matches this invoice */ unregistered: boolean; /** why a destination change cannot be started */ changeReason: string | null;
  rescreenReason: string | null; onClose: () => void; onChange: () => void; onReject: () => void; onRescreen: () => void;
}) {
  const signer = useSigner();
  return (
    <Sheet title="Resolve this block" onClose={onClose}>
      <p style={{ margin: 0, color: T.mute }}>How do you want to resolve this?</p>
      {unregistered ? (
        <Option title="The supplier is not registered yet" body="Register the supplier with its payout address, then screen this invoice again.">
          <Button href="/suppliers?register=1">Register supplier</Button>
        </Option>
      ) : (
        <Option title="The supplier genuinely changed its address" body={`The supplier must sign the change with its ML-DSA-65 key, then you approve it with ${signer.key}.`}>
          <Button onClick={onChange} disabledReason={changeReason}>Start destination change</Button>
        </Option>
      )}
      <Option title="This invoice is fraudulent" body="Leave it blocked. It can’t be paid, and the record stays in the audit trail.">
        <Button kind="danger" onClick={onReject}>Keep it blocked</Button>
      </Option>
      <Option title="The address was read incorrectly" body="Re-run extraction and screening on this document.">
        <Button kind="white" icon="refresh" onClick={onRescreen} disabledReason={rescreenReason}>Re-screen</Button>
      </Option>
    </Sheet>
  );
}
