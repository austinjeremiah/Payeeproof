import { sha256 } from '@noble/hashes/sha2';
import { Address } from '@stellar/stellar-sdk';

/**
 * 32-byte commitment to a G... or C... address: sha256 of its ScVal XDR.
 * Same bytes as `address_commit` in backend/contracts/common/src/hashing.rs.
 */
export function addressCommit(address: string): Uint8Array {
  return sha256(Address.fromString(address).toScVal().toXDR());
}
