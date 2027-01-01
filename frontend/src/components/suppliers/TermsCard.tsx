'use client';
import { Card, DefList, Mono, Note } from '@/components/ui';
import { T } from '@/lib/theme';
import type { Supplier } from '@/types/api';

/**
 * The two facts about a supplier that are neither identity nor key: where its
 * invoices come from, and what it expects to be paid in.
 *
 * They sit together because they are the same kind of thing. Neither can
 * authorise a payment, and both narrow what an ordinary invoice from this
 * supplier looks like, so that an unusual one is visible as unusual.
 */
export function TermsCard({ supplier }: { supplier: Supplier }) {
  const email = supplier.contactEmail;
  const currency = supplier.preferredCurrency;

  return (
    <Card title="How this supplier invoices" order={3} style={{ flex: '1 1 420px' }}>
      <DefList
        rows={[
          [
            'Invoices from',
            email
              ? <Mono size={13}>{email}</Mono>
              : <span style={{ color: T.mute }}>no address on file</span>,
          ],
          [
            'Settles in',
            currency
              ? <Mono size={13}>{currency}</Mono>
              : <span style={{ color: T.mute }}>whatever the invoice says</span>,
          ],
        ]}
      />
      <div style={{ marginTop: 14 }}>
        <Note>
          {email
            ? 'Mail from this address is checked against the sending domain’s DKIM signature ' +
              'and recorded. It still decides nothing: where the money goes is read off the ' +
              'document and compared with the on-chain registry, exactly as for an upload.'
            : 'With no address on file, an emailed invoice is still read and screened the same ' +
              'way. The registry check is what protects the payment, not the sender.'}
        </Note>
      </div>
      {currency && (
        <div style={{ marginTop: 10 }}>
          <Note>
            An invoice from {supplier.legalName} written in anything but {currency} is held for a
            person. The treasury buys the {currency} it needs at settlement, in one atomic
            operation, rather than holding every currency in advance.
          </Note>
        </div>
      )}
    </Card>
  );
}
