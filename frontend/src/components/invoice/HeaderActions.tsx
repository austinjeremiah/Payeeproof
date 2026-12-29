import type { ReactNode } from 'react';
import { Button } from '@/components/ui';
import { useSigner } from '@/hooks/signer';
import { T } from '@/lib/theme';
import type { InvoiceStatus } from '@/types/api';

const WHY: Partial<Record<InvoiceStatus, string>> = {
  UPLOADED: 'Screening in progress.', EXTRACTED: 'Screening in progress.', BLOCKED: 'Resolve the blocking finding first.',
  VERIFIED: 'Approve before paying.', EXTRACTION_FAILED: 'The document could not be read.',
};
const Reason = ({ children }: { children: ReactNode }) => <span style={{ fontSize: 13.5, color: T.mute }}>{children}</span>;
const Row = ({ children }: { children: ReactNode }) => <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14 }}>{children}</div>;

export function HeaderActions({ status, walletReason, payBusy, payMenu, onApprove, onReceipt }: {
  status: InvoiceStatus; walletReason: string | null; payBusy: string | null; payMenu: ReactNode; onApprove: () => void; onReceipt: () => void;
}) {
  const signer = useSigner();
  if (status === 'SETTLED') return <Button kind="white" icon="down" onClick={onReceipt}>Download receipt</Button>;
  // A failed settlement keeps its retry inside the banner that explains it.
  if (status === 'SETTLEMENT_FAILED') return null;
  if (status === 'APPROVED') {
    if (payBusy) return <Button busy={payBusy}>Pay invoice</Button>;
    if (walletReason) return <Row><Reason>{walletReason}</Reason><Button disabledReason={walletReason}>Pay invoice</Button></Row>;
    return <>{payMenu}</>;
  }
  const why = (status === 'VERIFIED' && walletReason) || WHY[status] || '';
  return (
    <Row>
      <Reason>{why}</Reason>
      {status === 'VERIFIED' && <Button icon={signer.icon} onClick={onApprove} disabledReason={walletReason}>Approve</Button>}
      <Button disabledReason={why}>Pay invoice</Button>
    </Row>
  );
}
