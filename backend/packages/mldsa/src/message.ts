import { beU32, beU64, concatBytes } from './bytes.js';
import { addressCommit } from './commit.js';

export const NETWORK_ID_TESTNET = 2;

/**
 * The 87 bytes a supplier signs to move its payout address (00-CONTRACT §8.3).
 * The contract rebuilds the same bytes, so any difference fails verification.
 */
export function destChangeMessage(params: {
  supplierId: Uint8Array; // 32 bytes
  newDestination: string; // G... or C...
  nonce: bigint;
  networkId?: number;
}): Uint8Array {
  const { supplierId, newDestination, nonce, networkId = NETWORK_ID_TESTNET } = params;
  if (supplierId.length !== 32) throw new Error('supplierId must be 32 bytes');

  return concatBytes(
    new TextEncoder().encode('PAYEEPROOF'),
    Uint8Array.of(0x01),
    supplierId,
    addressCommit(newDestination),
    beU64(nonce),
    beU32(networkId),
  );
}
