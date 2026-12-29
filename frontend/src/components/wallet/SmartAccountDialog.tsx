'use client';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { useSigner } from '@/hooks/signer';
import { T } from '@/lib/theme';

export function SmartAccountDialog({ onClose }: { onClose: () => void }) {
  const { account } = useSigner();
  return (
    <Dialog title="What is a smart account?" onClose={onClose} foot={<Button onClick={onClose}>Got it</Button>}>
      <p style={{ margin: 0, color: T.soft, textWrap: 'pretty' }}>{account}</p>
    </Dialog>
  );
}
