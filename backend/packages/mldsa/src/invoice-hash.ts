import { sha256 } from '@noble/hashes/sha2';
import { xdr } from '@stellar/stellar-sdk';
import { beI128, beU64, concatBytes, hex } from './bytes.js';
import { addressCommit } from './commit.js';

const SEP = Uint8Array.of(0x1f);

/**
 * On-chain identity of an invoice, as hex (00-CONTRACT §8.2). The payout address
 * is part of it, so a tampered copy gets a different hash.
 */
export function invoiceHashOf(p: {
  supplierId: string; // hex
  invoiceNumber: string;
  amountMinor: bigint;
  currency: string;
  beneficiary: string; // G... or C...
  dueDate: Date;
}): string {
  return hex(
    sha256(
      concatBytes(
        Buffer.from(p.supplierId, 'hex'),
        new TextEncoder().encode(p.invoiceNumber),
        SEP,
        beI128(p.amountMinor),
        xdr.ScVal.scvSymbol(p.currency).toXDR(),
        SEP,
        addressCommit(p.beneficiary),
        beU64(BigInt(Math.floor(p.dueDate.getTime() / 1000))),
      ),
    ),
  );
}
