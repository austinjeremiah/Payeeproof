import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import {
  destChangeMessage,
  newSupplierKeypair,
  signDestChange,
  verifyDestChange,
  verifyingKeyOf,
} from '../src/index.js';
import { buildVectors } from './vectors.js';

const params = {
  supplierId: new Uint8Array(32).fill(9),
  newDestination: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
  nonce: 1n,
};

test('output still matches the vectors the Rust contract is tested against', () => {
  const saved = JSON.parse(readFileSync(new URL('./vectors.json', import.meta.url), 'utf8'));
  expect(buildVectors()).toEqual(saved);
});

test('sizes are what the contract types require', () => {
  const { seed, verifyingKey } = newSupplierKeypair();
  const message = destChangeMessage(params);
  expect(message).toHaveLength(87);
  expect(verifyingKey).toHaveLength(1952);
  expect(verifyingKeyOf(seed)).toEqual(verifyingKey);
  expect(signDestChange(seed, message)).toHaveLength(3309);
});

test('a signature only verifies for the exact change that was signed', () => {
  const { seed, verifyingKey } = newSupplierKeypair();
  const message = destChangeMessage(params);
  const signature = signDestChange(seed, message);
  expect(verifyDestChange(verifyingKey, message, signature)).toBe(true);

  const otherNonce = destChangeMessage({ ...params, nonce: 2n });
  expect(verifyDestChange(verifyingKey, otherNonce, signature)).toBe(false);
  expect(verifyDestChange(newSupplierKeypair().verifyingKey, message, signature)).toBe(false);
});

test('a malformed supplier id is rejected before signing', () => {
  expect(() => destChangeMessage({ ...params, supplierId: new Uint8Array(31) })).toThrow();
});
