import { StrKey } from '@stellar/stellar-sdk';
import type { ExtractedInvoice } from './agent.js';
import type { RegexExtraction } from './regex.js';

export interface MergedExtraction {
  invoiceNumber: string | null;
  supplierNameRaw: string | null;
  amountRaw: string | null;
  currency: string;
  beneficiary: string | null;
  dueDate: string | null;
  confidence: number;
  engine: 'hybrid';
  ambiguousAddresses: string[];
  /** Set when the model and the text layer disagree about the payout address. */
  addressDisagreement: { model: string | null; text: string | null } | null;
}

const isStellarAddress = (a: string) =>
  StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a);

/**
 * The vision model supplies the fields; the text layer cross-checks the one
 * that can lose money.
 *
 * A payout address is a 56-character base32 string with no redundancy, so a
 * single transposed character is both undetectable by eye and fatal. PyMuPDF
 * reproduces it exactly; a vision model can drop a character. Where the text
 * layer found exactly one valid address, that spelling wins — and if the model
 * read a *different* address, that disagreement is recorded and drops
 * confidence, because it means the document is ambiguous about who gets paid.
 */
export function mergeExtraction(
  llm: ExtractedInvoice,
  rx: RegexExtraction,
): MergedExtraction {
  const modelAddress =
    llm.beneficiary && isStellarAddress(llm.beneficiary) ? llm.beneficiary : null;
  const textAddress = rx.beneficiary;

  const beneficiary = textAddress ?? modelAddress;

  const disagreement =
    modelAddress && textAddress && modelAddress !== textAddress
      ? { model: modelAddress, text: textAddress }
      : null;

  const ambiguous = rx.allAddresses.length > 1;

  let confidence = llm.confidence;
  if (ambiguous) confidence = Math.min(confidence, 0.4);
  if (disagreement) confidence = Math.min(confidence, 0.3);
  if (!beneficiary) confidence = Math.min(confidence, 0.2);

  return {
    invoiceNumber: llm.invoiceNumber ?? rx.invoiceNumber,
    supplierNameRaw: llm.supplierName,
    amountRaw: llm.amount ?? rx.amountRaw,
    currency: (llm.currency ?? rx.currency ?? 'USDC').toUpperCase(),
    beneficiary,
    dueDate: llm.dueDate ?? rx.dueDate,
    confidence,
    engine: 'hybrid',
    ambiguousAddresses: rx.allAddresses,
    addressDisagreement: disagreement,
  };
}
