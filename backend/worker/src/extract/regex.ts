import { StrKey } from '@stellar/stellar-sdk';

/**
 * Deterministic backstop. The LLM may be unavailable, rate-limited or wrong,
 * and the one field the whole fraud demo hinges on — the payout address — is a
 * strict 56-character strkey. Regex is strictly better than an LLM here, so it
 * wins on conflict for that field (see merge.ts).
 */
const STRKEY = /\b[GC][A-Z2-7]{55}\b/g;

export function findStellarAddresses(text: string): string[] {
  const hits = text.match(STRKEY) ?? [];
  return [...new Set(hits)].filter(
    (a) => StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a),
  );
}

const AMOUNT =
  /(?:total|amount\s+due|balance\s+due|total\s+payable)\s*[:\-]?\s*(?:USDC?|EURC?|[$€£])?\s*([\d,]+\.\d{2})/i;
const INVOICE_NO =
  /(?:invoice\s*(?:no|number|#)|inv\s*#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-\/]{2,})/i;
const CURRENCY = /\b(USDC|EURC|USD|EUR)\b/i;
const DUE_DATE = /(?:due\s*(?:date)?|payment\s+due)\s*[:\-]?\s*([0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}\s+\w+\s+[0-9]{4})/i;

/** How sure we can be without the vision model reading the page as well. */
export const TEXT_ONLY_CONFIDENCE = 0.6;

export interface RegexExtraction {
  beneficiary: string | null;
  allAddresses: string[];
  amountRaw: string | null;
  invoiceNumber: string | null;
  currency: string | null;
  dueDate: string | null;
}

export function regexExtract(text: string): RegexExtraction {
  const addresses = findStellarAddresses(text);
  return {
    // Only commit to an address when it is unambiguous. Two addresses on a
    // document is itself a signal, not something to guess between.
    beneficiary: addresses.length === 1 ? addresses[0]! : null,
    allAddresses: addresses,
    amountRaw: text.match(AMOUNT)?.[1] ?? null,
    invoiceNumber: text.match(INVOICE_NO)?.[1] ?? null,
    currency: text.match(CURRENCY)?.[1]?.toUpperCase() ?? null,
    dueDate: text.match(DUE_DATE)?.[1] ?? null,
  };
}
