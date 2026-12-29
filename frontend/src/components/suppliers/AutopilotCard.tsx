'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Amount, Button, Card, ErrorState, Note, StatusBadge, TxLink, toast } from '@/components/ui';
import { useSetAutopilot } from '@/hooks/mutations';
import { useAutopilot } from '@/hooks/queries';
import { formatAmount, formatDate } from '@/lib/format';
import { T } from '@/lib/theme';
import type { AutopilotOutcome, Supplier } from '@/types/api';

/**
 * The autopilot mandate.
 *
 * This card is where a person hands over the authority to spend, so it says
 * in one sentence exactly what it is handing over, and shows every decision
 * made under it since. Nothing downstream can widen what is granted here.
 */

const CEILINGS = [
  { label: '1,000', minor: '10000000000' },
  { label: '5,000', minor: '50000000000' },
  { label: '10,000', minor: '100000000000' },
  { label: '25,000', minor: '250000000000' },
];

const OUTCOME: Record<AutopilotOutcome, { bg: string; fg: string; says: string }> = {
  PAY: { bg: T.greenBg, fg: T.greenText, says: 'Paid' },
  HOLD: { bg: T.amberBg, fg: T.amberText, says: 'Held for you' },
  BLOCK: { bg: T.redBg, fg: T.redText, says: 'Refused' },
};

export function OutcomeBadge({ outcome }: { outcome: AutopilotOutcome }) {
  const o = OUTCOME[outcome];
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', background: o.bg, color: o.fg, borderRadius: 999, padding: '3px 11px', fontSize: 12.5, fontWeight: 600, whiteSpace: 'nowrap' }}>
      {o.says}
    </span>
  );
}

export function AutopilotCard({ supplier }: { supplier: Supplier }) {
  const { data, error, isPending } = useAutopilot(supplier.supplierId);
  const set = useSetAutopilot();
  const [ceiling, setCeiling] = useState('100000000000');
  const hasKey = Boolean(supplier.mldsaPublicKey);

  const grant = (enabled: boolean) =>
    set.mutate(
      { supplierId: supplier.supplierId, enabled, maxAmountMinor: ceiling, allowedCurrencies: ['USDC'] },
      {
        onSuccess: (p) =>
          toast(enabled ? 'Autopilot is on' : 'Autopilot is off', {
            body: enabled ? p.summary : `${supplier.legalName} will wait for you again.`,
          }),
      },
    );

  const on = data?.enabled ?? false;

  return (
    <Card
      title="Autopilot"
      order={5}
      right={on ? <OutcomeBadge outcome="PAY" /> : undefined}
    >
      {error && <ErrorState error={error} />}

      {!hasKey && (
        <Note>
          <strong style={{ fontWeight: 600 }}>No ML-DSA-65 key on file.</strong>{' '}
          <span style={{ color: T.soft }}>
            Autopilot cannot be granted to a supplier whose payout address nobody can
            prove they changed. Register a key first.
          </span>
        </Note>
      )}

      {hasKey && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <p style={{ margin: 0, fontSize: 14, color: T.soft, lineHeight: 1.6 }}>
            {on ? (
              <>
                Autopilot may pay <strong style={{ color: T.ink, fontWeight: 600 }}>{supplier.legalName}</strong> up to{' '}
                <strong style={{ color: T.ink, fontWeight: 600 }}>{formatAmount(data?.maxAmountMinor ?? '0')} USDC</strong> per
                invoice, without asking you. It still pays nothing that the policy checks
                refuse, or that the risk review objects to.
              </>
            ) : (
              <>Every invoice from this supplier waits for you to approve it.</>
            )}
          </p>

          {!on && (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 13.5, color: T.mute }}>Ceiling per invoice</span>
              {CEILINGS.map((c) => (
                <button key={c.minor} type="button" onClick={() => setCeiling(c.minor)}
                  style={{
                    background: ceiling === c.minor ? T.ink : T.raise,
                    color: ceiling === c.minor ? T.white : T.ink,
                    border: 0, borderRadius: 999, padding: '7px 14px', fontSize: 13.5,
                    fontFamily: T.sans, cursor: 'pointer',
                  }}>
                  {c.label}
                </button>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            {on ? (
              <Button kind="ghost" icon="ban" busy={set.isPending ? 'Turning it off…' : null} onClick={() => grant(false)}>
                Turn autopilot off
              </Button>
            ) : (
              <Button icon="bot" busy={set.isPending ? 'Granting…' : null} onClick={() => grant(true)}>
                Let autopilot pay up to {CEILINGS.find((c) => c.minor === ceiling)?.label}
              </Button>
            )}
            {on && data?.expiresAt && (
              <span style={{ fontSize: 13.5, color: T.mute }}>Expires {formatDate(data.expiresAt)}</span>
            )}
          </div>

          {set.error && <ErrorState error={set.error} />}

          {!isPending && data && data.recentDecisions.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>What it decided</h3>
              {data.recentDecisions.map((d) => (
                <div key={d.invoiceId}
                  style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'baseline', padding: '10px 0', borderTop: `1px solid ${T.line}` }}>
                  <OutcomeBadge outcome={d.outcome} />
                  <Link href={`/invoices/${d.invoiceId}`} style={{ color: T.ink, fontSize: 13.5, fontWeight: 500 }}>
                    {d.invoiceNumber ?? 'invoice'}
                  </Link>
                  <span style={{ fontSize: 13.5 }}><Amount minor={d.amountMinor} /></span>
                  {d.txHash && <TxLink hash={d.txHash} />}
                  <p style={{ margin: 0, flexBasis: '100%', fontSize: 13, color: T.mute, lineHeight: 1.55 }}>{d.reason}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
