'use client';
import { useState, type ReactNode } from 'react';
import { Button, Card, CopyField, Skeleton, toastError } from '@/components/ui';
import { downloadDocument } from '@/lib/download';
import { formatAmount, formatDate, shortHash } from '@/lib/format';
import { T } from '@/lib/theme';
import type { InvoiceDetail } from '@/types/api';
import type { Fields } from './fields';

const INK = '#1B1E24';
const LABEL = '#4A505B';

function useDownload(invoiceId: string, fileName: string) {
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try { await downloadDocument(invoiceId, fileName); }
    catch (e) { toastError(e); }
    finally { setBusy(false); }
  };
  return { busy, download };
}

/** A drawing of the invoice made from what was read, not the file itself. */
function Paper({ fields: f, taxId, reading, flagged }: { fields: Fields; taxId: string | null; reading: boolean; flagged: boolean }) {
  const or = (value: ReactNode, width: number) => value ?? (reading ? <Skeleton width={width} height={10} /> : <span style={{ display: 'inline-block', width, maxWidth: '100%', borderBottom: '1px solid #C9CCD1' }}>&nbsp;</span>);
  return (
    <div role="img" aria-label="Preview of the uploaded invoice" style={{ aspectRatio: '3/3.5', background: T.paper, color: INK, borderRadius: 18, padding: '9%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 14, fontSize: 12, lineHeight: 1.45, overflowWrap: 'anywhere' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
        <strong style={{ fontSize: 14, minWidth: 0 }}>{or(f.supplierName, 150)}</strong><span style={{ fontSize: 17, fontWeight: 700, whiteSpace: 'nowrap', flex: 'none' }}>Invoice</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0,1fr)', gap: '3px 18px', color: LABEL }}>
        <span>Number</span><span style={{ color: INK }}>{or(f.number, 90)}</span>
        <span>Tax ID</span><span style={{ color: INK }}>{or(taxId, 80)}</span>
        <span>Due</span><span style={{ color: INK }}>{or(f.dueDate && formatDate(f.dueDate), 70)}</span>
      </div>
      <div style={{ marginTop: 'auto', borderTop: '1px solid #C9CCD1', paddingTop: 12, display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, fontSize: 15, fontWeight: 700 }}>
        <span>Total due</span><span>{or(f.amountMinor && `${formatAmount(f.amountMinor)} ${f.currency}`, 100)}</span>
      </div>
      <div style={{ outline: `2px solid ${flagged ? T.red : 'transparent'}`, outlineOffset: 6, borderRadius: 2 }}>
        <span style={{ color: LABEL }}>Pay to (Stellar)</span><br />
        <span style={{ fontFamily: T.mono, fontSize: 11, wordBreak: 'break-all' }}>{or(f.beneficiary, 190)}</span>
      </div>
    </div>
  );
}

export function DocumentCard({ invoice, fields, taxId, reading, flagged }: {
  invoice: InvoiceDetail; fields: Fields; taxId: string | null; reading: boolean; flagged: boolean;
}) {
  const { busy, download } = useDownload(invoice.invoiceId, invoice.fileName);
  return (
    <Card order={1} title="Document" style={{ flex: '1 1 320px' }}
      right={<Button kind="link" icon="down" busy={busy ? 'Downloading…' : null} onClick={() => void download()}>Download</Button>}>
      <Paper fields={fields} taxId={taxId} reading={reading} flagged={flagged} />
      <div style={{ marginTop: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 14 }}>
        <span style={{ color: T.mute }}>SHA-256</span><CopyField value={invoice.docSha256} short={shortHash} />
      </div>
      <p style={{ margin: '4px 0 0', color: T.mute, fontSize: 13.5 }}>This hash is committed on-chain with the invoice.</p>
    </Card>
  );
}
