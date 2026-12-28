import {
  addressCommit,
  destChangeMessage,
  hex,
  signDestChange,
  supplierId,
  verifyingKeyOf,
} from '../src/index.js';

// Published on purpose: a fixed test key that never holds a real supplier.
export const TEST_SEED = Uint8Array.from({ length: 32 }, (_, i) => i);

const DESTINATIONS = [
  'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5', // wallet
  'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA', // contract
];

export function buildVectors() {
  const seed = Buffer.from(TEST_SEED).toString('base64url');
  const id = supplierId('Northwind Components', 'GB-1234567');
  return {
    seed: hex(TEST_SEED),
    public_key: hex(verifyingKeyOf(seed)),
    supplier_id: id,
    nonce: 1,
    changes: DESTINATIONS.map((destination) => {
      const message = destChangeMessage({
        supplierId: Buffer.from(id, 'hex'),
        newDestination: destination,
        nonce: 1n,
      });
      return {
        destination,
        commit: hex(addressCommit(destination)),
        message: hex(message),
        signature: hex(signDestChange(seed, message)),
      };
    }),
  };
}
