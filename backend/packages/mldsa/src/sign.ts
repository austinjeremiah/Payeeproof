import { generateKeypair, Signer, verify } from 'mldsa65-wasm';

/** Domain separation: a signature made for anything else never verifies here. */
export const DEST_CHANGE_CONTEXT = new TextEncoder().encode('PAYEEPROOF-DEST-CHANGE-V1');

// mldsa65-wasm speaks unpadded base64url. Everything outside this file uses
// bytes, except the seed, which stays the string it is stored as in .env.
const fromBase64Url = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'));
const toBase64Url = (b: Uint8Array) => Buffer.from(b).toString('base64url');

export function newSupplierKeypair(): { seed: string; verifyingKey: Uint8Array } {
  const { seed, verifyingKey } = generateKeypair();
  return { seed, verifyingKey: fromBase64Url(verifyingKey) };
}

function withSigner<T>(seed: string, use: (signer: Signer) => T): T {
  const signer = new Signer(seed);
  try {
    return use(signer);
  } finally {
    signer.free(); // wipes the seed from wasm memory
  }
}

/** The 1,952-byte public key for a stored seed. */
export function verifyingKeyOf(seed: string): Uint8Array {
  return withSigner(seed, (s) => fromBase64Url(s.verifyingKey()));
}

/** Signs the bytes from `destChangeMessage`; returns 3,309 bytes. */
export function signDestChange(seed: string, message: Uint8Array): Uint8Array {
  return withSigner(seed, (s) => fromBase64Url(s.sign(message, DEST_CHANGE_CONTEXT)));
}

/** Off-chain check, for a readable error before the contract aborts. */
export function verifyDestChange(
  verifyingKey: Uint8Array,
  message: Uint8Array,
  signature: Uint8Array,
): boolean {
  return verify(
    toBase64Url(verifyingKey),
    message,
    toBase64Url(signature),
    DEST_CHANGE_CONTEXT,
  );
}
