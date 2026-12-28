import { StrKey } from '@stellar/stellar-sdk';

/** Decode a G... or C... strkey to its raw 32-byte payload. */
export function strkeyBytes(address: string): Uint8Array {
  if (StrKey.isValidEd25519PublicKey(address)) {
    return StrKey.decodeEd25519PublicKey(address);
  }
  if (StrKey.isValidContract(address)) {
    return StrKey.decodeContract(address);
  }
  throw new Error(`not a G... or C... address: ${address}`);
}

export function beU64(n: bigint): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n, false);
  return b;
}

export function beU32(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, false);
  return b;
}

/** Big-endian two's-complement i128, 16 bytes — 00-CONTRACT.md §8.2. */
export function beI128(v: bigint): Uint8Array {
  const out = new Uint8Array(16);
  let x = v < 0n ? (1n << 128n) + v : v;
  for (let i = 15; i >= 0; i--) {
    out[i] = Number(x & 0xffn);
    x >>= 8n;
  }
  return out;
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

export function hex(b: Uint8Array): string {
  return Buffer.from(b).toString('hex');
}
