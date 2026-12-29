// supplier_id, per 00-CONTRACT.md §8.1 — frozen, no XDR, no parity risk.
import { sha256 } from '@noble/hashes/sha2';
import { concatBytes, hex } from './bytes.js';

const SEP = Uint8Array.of(0x1f);

/** sha256( utf8(lowercase(trim(legal_name))) ‖ 0x1F ‖ utf8(trim(tax_id)) ), as hex. */
export function supplierId(legalName: string, taxId: string): string {
  const bytes = concatBytes(
    new TextEncoder().encode(legalName.trim().toLowerCase()),
    SEP,
    new TextEncoder().encode(taxId.trim()),
  );
  return hex(sha256(bytes));
}
