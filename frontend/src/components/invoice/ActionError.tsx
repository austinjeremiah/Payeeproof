import { Button, ErrorState } from '@/components/ui';
import { errorCode } from '@/lib/errors';
import { T } from '@/lib/theme';

export interface Failure { error: unknown; /** repeats the action that failed */ retry: () => void }

/** A failed payment or screening, with the step that actually gets the user unstuck. */
export function ActionError({ failure, supplierId, onRescreen }: { failure: Failure; supplierId: string | null; onRescreen: () => void }) {
  const code = errorCode(failure.error);
  const stale = ['VERDICT_STALE', 'VERDICT_EXPIRED', 'VERDICT_NOT_FOUND', 'NOT_SCREENED', 'SCREENING_TIMEOUT', 'INVOICE_ALREADY_SETTLED'].includes(code);
  const supplier = supplierId && ['SUPPLIER_SUSPENDED', 'SUPPLIER_NOT_FOUND', 'BENEFICIARY_MISMATCH', 'COOLDOWN_ACTIVE'].includes(code);
  const transient = ['WALLET', 'NETWORK', 'CHAIN_ERROR', 'TRANSFER_FAILED', 'BAD_RESPONSE', 'ORACLE_STALE', 'UNKNOWN', 'INTERNAL'].includes(code);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start' }}>
      <div style={{ alignSelf: 'stretch' }}><ErrorState error={failure.error} /></div>
      {stale && <Button kind="white" icon="refresh" style={{ background: T.card }} onClick={onRescreen}>Re-screen</Button>}
      {supplier && <Button kind="white" href={`/suppliers/${supplierId}`}>View supplier</Button>}
      {transient && <Button kind="white" icon="refresh" onClick={failure.retry}>Try again</Button>}
    </div>
  );
}
