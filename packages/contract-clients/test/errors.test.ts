import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CONTRACT_ERRORS, decodeContractError } from '../src/types.js';

test('error codes match the Rust enum', () => {
  const rust = readFileSync(
    new URL('../../../backend/contracts/common/src/errors.rs', import.meta.url),
    'utf8',
  );
  const expected = Object.fromEntries(
    [...rust.matchAll(/^\s+(\w+)\s*=\s*(\d+),/gm)].map(([, name, n]) => [
      n,
      name!.replace(/(?<=[a-z])(?=[A-Z])/g, '_').toUpperCase(),
    ]),
  );
  expect(Object.keys(expected).length).toBeGreaterThan(0);
  expect({ ...CONTRACT_ERRORS }).toEqual(expected);
});

test('decodes a contract error from an RPC message', () => {
  expect(decodeContractError(new Error('HostError: Error(Contract, #12)'))).toBe('BENEFICIARY_MISMATCH');
  expect(decodeContractError('network down')).toBeNull();
});
