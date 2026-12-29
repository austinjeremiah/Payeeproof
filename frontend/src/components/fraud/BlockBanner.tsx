import type { ReactNode } from 'react';
import { Button, copyText, FullAddress, Icon, Mono } from '@/components/ui';
import { formatAmount } from '@/lib/format';
import { T } from '@/lib/theme';
import type { FraudFinding } from '@/types/api';
import { blocking, CONTRACT_ERROR, FINDING_TITLE, readable } from './codes';

const HEADING = '#2A0E13';
const TEXT = '#5B2630';
const BOX = { flex: '1 1 380px', minWidth: 0, boxSizing: 'border-box', borderRadius: 20, background: 'rgba(255,255,255,.86)', padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 10 } as const;

function Box({ title, sub, action, children }: { title: string; sub?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div style={BOX}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{title} {sub && <span style={{ fontWeight: 400, color: T.mute }}>{sub}</span>}</h3>{action}
      </div>
      {children}
    </div>
  );
}
const Copy = ({ value, what }: { value: string; what: string }) => (
  <Button kind="ghost" icon="copy" aria-label={`Copy ${what}`} style={{ minHeight: 32, padding: '0 10px', fontSize: 13 }} onClick={() => void copyText(value)}>Copy</Button>
);

function Addresses({ expected, observed }: { expected: string; observed: string }) {
  return (
    <>
      <Box title="Registry says" sub="authorised" action={<Copy value={expected} what="registry address" />}><FullAddress value={expected} tone="good" /></Box>
      <Box title="This invoice says" sub="observed" action={<Copy value={observed} what="invoice address" />}><FullAddress value={observed} against={expected} /></Box>
    </>
  );
}
const Value = ({ children, color }: { children: string; color: string }) => <Mono color={color} size={15} style={{ overflowWrap: 'anywhere' }}>{children || '—'}</Mono>;

function ChainRefusal({ finding }: { finding: FraudFinding }) {
  const error = CONTRACT_ERROR[finding.code];
  if (!error) return null;
  return (
    <details style={{ background: 'rgba(255,255,255,.62)', borderRadius: 18, padding: '0 18px' }}>
      <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', gap: 10, fontWeight: 600, fontSize: 14.5 }}><Icon name="chev" size={15} />The chain refuses it too</summary>
      <div style={{ padding: '0 0 16px 25px', fontFamily: T.mono, fontSize: 13, lineHeight: 1.7, color: T.body, overflowWrap: 'anywhere' }}>
        simulateTransaction → <span style={{ color: T.redText }}>Error(Contract, #{error[0]})</span> {error[1]}
        {finding.code === 'BENEFICIARY_MISMATCH' && <><br />settlement.execute_payment re-reads the registry and rejects any beneficiary that is not the supplier’s current authorised destination.</>}
      </div>
    </details>
  );
}

export function BlockBanner({ findings, supplierName, registryAddress, invoiceAddress, amountMinor, currency, onResolve }: {
  findings: FraudFinding[]; supplierName: string; registryAddress: string | null; invoiceAddress: string | null;
  amountMinor: string | null; currency: string; onResolve: () => void;
}) {
  const [main, ...rest] = blocking(findings);
  // Without an address on the document there is nothing to compare, so the finding speaks for itself.
  const mismatch = main?.code === 'BENEFICIARY_MISMATCH' && Boolean(invoiceAddress);
  const expected = main?.expected || registryAddress;
  const observed = main?.observed || invoiceAddress;
  return (
    <section role="alert" className="sheen" style={{ borderRadius: 28, background: T.rose, boxShadow: `inset 0 0 0 2px ${T.red},0 24px 60px -24px rgba(212,86,107,.55)`, padding: '28px 30px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 16, flex: '1 1 440px', minWidth: 0 }}>
          <span style={{ color: T.redText, display: 'flex', marginTop: 3 }}><Icon name="ban" size={34} /></span>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 42, lineHeight: 1.05, fontWeight: 400, letterSpacing: '-.03em', color: HEADING }}>Payment blocked</h2>
            <p style={{ margin: '8px 0 0', fontSize: 17, color: TEXT, maxWidth: '62ch', textWrap: 'pretty' }}>
              {mismatch ? `This invoice asks to be paid to an address ${supplierName} has never authorised.` : main?.detail ?? 'This invoice did not pass screening. Re-screen it to see why.'}
            </p>
          </div>
        </div>
        <Button style={{ minHeight: 46, padding: '0 24px', border: 0 }} onClick={onResolve}>Resolve</Button>
      </div>
      {main && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
          {mismatch && expected && observed
            ? <Addresses expected={expected} observed={observed} />
            : <><Box title="Expected"><Value color={T.greenText}>{readable(main, main.expected)}</Value></Box><Box title="Observed"><Value color={T.redText}>{readable(main, main.observed)}</Value></Box></>}
        </div>
      )}
      {mismatch && (
        <p style={{ margin: 0, color: TEXT }}>
          No signed destination change is pending. Paying this invoice would send{' '}
          <strong style={{ color: HEADING, fontWeight: 600 }}>{amountMinor ? `${formatAmount(amountMinor)} ${currency}` : 'its full amount'}</strong> to a third party.
        </p>
      )}
      {rest.map((f) => <p key={f.findingId} style={{ margin: 0, color: TEXT }}><strong style={{ color: HEADING, fontWeight: 600 }}>{FINDING_TITLE[f.code] ?? f.code}.</strong> {f.detail}</p>)}
      {main && <ChainRefusal finding={main} />}
    </section>
  );
}
