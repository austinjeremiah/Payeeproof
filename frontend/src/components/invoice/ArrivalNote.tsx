import { Icon, Mono } from '@/components/ui';
import { T } from '@/lib/theme';
import type { InvoiceArrival } from '@/types/api';

/**
 * How this invoice reached us.
 *
 * Only shown for an invoice that arrived by itself, because that is the part
 * worth saying: nobody opened the email, nobody saved the attachment, nobody
 * pressed upload.
 *
 * The sender line is deliberately phrased as evidence rather than permission.
 * DKIM proves a message really came from a domain and was not altered on the
 * way; it says nothing about where the money should go. That is settled by
 * comparing the document against the registry on Stellar, exactly as it is
 * for an invoice somebody uploaded by hand.
 */
export function ArrivalNote({ arrival }: { arrival?: InvoiceArrival }) {
  if (arrival?.source !== 'email') return null;
  const ok = arrival.senderVerified === true;

  return (
    <section
      style={{
        display: 'flex', gap: 12, alignItems: 'flex-start', background: T.card,
        borderRadius: 20, padding: '14px 18px', position: 'relative', zIndex: 3,
      }}
    >
      <span style={{ color: T.ink, display: 'flex', marginTop: 1 }}><Icon name="file" size={18} /></span>
      <div style={{ minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 14.5, fontWeight: 600 }}>
          This arrived by email{arrival.from ? <> from <Mono size={13.5} color={T.ink}>{arrival.from}</Mono></> : ''}.
        </p>
        <p style={{ margin: '3px 0 0', fontSize: 13.5, color: T.soft, lineHeight: 1.6 }}>
          <span style={{ color: ok ? T.greenText : T.amberText, fontWeight: 600 }}>
            {ok ? 'Sender verified. ' : 'Sender not verified. '}
          </span>
          {arrival.senderNote}{' '}
          Either way the payout address was checked against the registry on Stellar,
          because an email header is a claim and the registry is the record.
        </p>
      </div>
    </section>
  );
}
