// ML-DSA-65 destination-change message, per 00-CONTRACT.md §8.3 — THE FROZEN
// FORMAT. This file is a straight transcription of the reference TypeScript
// 00-CONTRACT.md §8.3 gives verbatim (strkey_bytes, not address_commit).
//
// ⚠️ KNOWN CROSS-DOC DISCREPANCY (flag for Backend A, do not resolve silently):
// BACKEND-A-CONTRACTS.md §A5.4 builds this same message using `address_commit`
// (the sha256 of the Address's XDR encoding) instead of the raw 32-byte
// strkey payload used here, and says to update 00-CONTRACT.md "once A5.2
// settles which [XDR] candidate wins" — but 00-CONTRACT.md §0 is explicit
// that nothing may contradict it until it is changed *there first*. As of
// this commit 00-CONTRACT.md has NOT been updated, so this file implements
// the frozen spec (strkey_bytes). If Backend A's deployed contract actually
// verifies against address_commit, every signature built here will panic
// on-chain with an opaque ml_dsa_65_verify failure — that is gate A5/B4's
// job to catch via the parity test. Do not change this file without first
// updating 00-CONTRACT.md §8.3 and telling Backend B.
import { beU32, beU64, concatBytes, strkeyBytes } from './bytes.js';

export const DEST_CHANGE_CONTEXT = new TextEncoder().encode(
  'PAYEEPROOF-DEST-CHANGE-V1',
);

export const NETWORK_ID_TESTNET = 2;

export function destChangeMessage(params: {
  supplierId: Uint8Array; // 32 bytes
  newDestination: string; // G... or C...
  nonce: bigint;
  networkId?: number;
}): Uint8Array {
  const { supplierId, newDestination, nonce, networkId = NETWORK_ID_TESTNET } = params;
  if (supplierId.length !== 32) throw new Error('supplierId must be 32 bytes');

  const out = concatBytes(
    new TextEncoder().encode('PAYEEPROOF'),
    Uint8Array.of(0x01),
    supplierId,
    strkeyBytes(newDestination),
    beU64(nonce),
    beU32(networkId),
  );
  if (out.length !== 87) {
    throw new Error(`dest change message must be 87 bytes, got ${out.length}`);
  }
  return out; // 87 bytes
}
