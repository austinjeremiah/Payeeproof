import { Mono } from '@/components/ui';
import { protocolOf } from '@/components/agent/protocol';
import type { Signer } from '@/hooks/signer';
import { changeOf, detail } from '@/lib/audit';
import { formatAmount, plural, shortAddr, shortWallet } from '@/lib/format';
import { T } from '@/lib/theme';
import type { AuditEntry } from '@/types/api';

/** ML-DSA-65 signatures have a fixed length (FIPS 204). */
const SIGNATURE_BYTES = 3309;

export function actorLine(e: AuditEntry, signer: Signer) {
  if (e.action === 'destination_change_requested') return 'System (supplier ML-DSA-65 signature)';
  if (e.actor === 'system') return 'System';
  const by = e.action.startsWith('agent_') ? 'agent' : signer.tagFor(e.actor);
  return `${shortWallet(e.actor)}${by ? ` (${by})` : ''}`;
}

const list = (v: unknown) => (Array.isArray(v) ? (v as { code?: unknown; severity?: unknown }[]) : []);
const names = (found: { code?: unknown }[]) => found.map((f) => String(f.code ?? 'unknown').toLowerCase().replace(/_/g, ' ')).join(', ');
const money = (e: AuditEntry) => {
  const minor = detail(e, 'amountMinor');
  return minor && /^\d+$/.test(minor) ? `${formatAmount(minor)} ${detail(e, 'currency') ?? 'USDC'}` : null;
};
const Addr = ({ a }: { a: string }) => <Mono>{shortAddr(a)}</Mono>;

/** Keeps unknown actions readable: their plain fields, long values shortened. */
function fallback(e: AuditEntry) {
  const parts = Object.entries(e.detail ?? {}).flatMap(([k, v]) =>
    ['string', 'number', 'boolean'].includes(typeof v) ? [`${k}: ${shortAddr(String(v), 24, 6)}`] : []);
  return parts.join(' · ') || null;
}

/** One sentence about the entry, or null when there is nothing to add. */
export function sentence(e: AuditEntry, supplierName: (id: string | null) => string | null) {
  switch (e.action) {
    case 'payment_settled':
    case 'invoice_settled': {
      const to = detail(e, 'beneficiary');
      const amount = money(e) ?? (detail(e, 'mode') === 'confidential' ? 'Confidential amount' : null);
      if (!amount && !to) return fallback(e);
      return <>{amount ?? 'Payment'} paid{to && <> to <Addr a={to} /></>}</>;
    }
    case 'invoice_approved': return 'Verdict bound to the current registry state';
    case 'destination_change_approved': {
      const c = changeOf(e);
      if (!c?.newDestination) return fallback(e);
      return <>{c.oldDestination && <><Addr a={c.oldDestination} /> → </>}<Addr a={c.newDestination} /></>;
    }
    case 'destination_change_requested': {
      const nonce = changeOf(e)?.nonce;
      const bytes = Number(detail(e, 'signatureBytes')) || SIGNATURE_BYTES;
      return `${nonce ? `Nonce ${nonce} · ` : ''}signature ${bytes.toLocaleString('en-GB')} bytes`;
    }
    case 'invoice_screened': {
      const found = list(e.detail?.findings);
      const blocking = found.filter((f) => f.severity === 'BLOCK'), warnings = found.filter((f) => f.severity === 'WARN');
      if (blocking.length) return <span style={{ color: T.redText }}>{plural(blocking.length, 'blocking finding')}: {names(blocking)}</span>;
      return warnings.length ? `No blocking findings · ${plural(warnings.length, 'warning')}: ${names(warnings)}` : 'No blocking findings';
    }
    case 'invoice_uploaded': return detail(e, 'fileName');
    case 'text_extracted': {
      const n = Number(detail(e, 'characters'));
      return [detail(e, 'engine'), n ? `${n.toLocaleString('en-GB')} characters` : null].filter(Boolean).join(' · ') || null;
    }
    case 'invoice_extracted': {
      const engine = detail(e, 'engine'), c = Number(detail(e, 'confidence'));
      return [engine && `${engine} engine`, c ? `${Math.round(c * 100)}% confidence` : null].filter(Boolean).join(' · ') || null;
    }
    case 'supplier_created':
    case 'supplier_registered':
    case 'supplier_suspended':
    case 'supplier_reactivated': {
      const name = detail(e, 'legalName') ?? supplierName(detail(e, 'supplierId'));
      const to = detail(e, 'destination');
      if (!name) return fallback(e);
      return <>{name}{to && <> · <Addr a={to} /></>}</>;
    }
    case 'registry_reconciled': return 'The app’s copy of this supplier was out of date and now matches the chain';
    case 'invoice_submitted_onchain': return 'Invoice hash and terms stored in the invoice registry';
    case 'proof_verified': return e.detail?.verifiedOnChain ? 'Amount shown to be in range, checked on-chain' : 'The proof did not verify on-chain';
    case 'agent_payment': {
      const payer = detail(e, 'payer'), protocol = detail(e, 'protocol');
      return <>{money(e) ?? 'Payment'}{payer && <> from <Addr a={payer} /></>}{protocol && ` over ${protocolOf(protocol).short}`}</>;
    }
    default: return (e.action.startsWith('treasury_') && money(e)) || fallback(e);
  }
}
