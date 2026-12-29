import { StrKey } from '@stellar/stellar-sdk';
import type { LlmExtraction } from './llm.js';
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
}

const isStellarAddress = (a: string) =>
  StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a);

export function mergeExtraction(
  llm: LlmExtraction,
  rx: RegexExtraction,
): MergedExtraction {
  // The address is the security-critical field: regex wins when unambiguous,
  // and an LLM-supplied address is only accepted if it actually parses.
  const beneficiary =
    rx.beneficiary ??
    (llm.beneficiary && isStellarAddress(llm.beneficiary) ? llm.beneficiary : null);

  // More than one address on the document is itself worth flagging.
  const ambiguous = rx.allAddresses.length > 1;
  const baseConfidence = llm.confidence ?? (rx.beneficiary ? 0.6 : 0.3);

  return {
    invoiceNumber: llm.invoiceNumber ?? rx.invoiceNumber,
    supplierNameRaw: llm.supplierName ?? null,
    amountRaw: llm.amount ?? rx.amountRaw,
    currency: (llm.currency ?? rx.currency ?? 'USDC').toUpperCase(),
    beneficiary,
    dueDate: llm.dueDate ?? rx.dueDate,
    confidence: ambiguous ? Math.min(baseConfidence, 0.4) : baseConfidence,
    engine: 'hybrid',
    ambiguousAddresses: rx.allAddresses,
  };
}
