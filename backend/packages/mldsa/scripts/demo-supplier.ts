// Used by backend/contracts/scripts/seed.sh. Reads the demo supplier's signing seed from
// stdin, or makes a new one if there is none, and prints one line:
//   <seed> <public key, hex> <supplier id, hex>
// The seed goes through pipes only, so it never shows up in a process list.
import { hex, newSupplierKeypair, supplierId, verifyingKeyOf } from '../src/index.js';

let input = '';
for await (const chunk of process.stdin) input += chunk;

const seed = input.trim() || newSupplierKeypair().seed;
console.log(seed, hex(verifyingKeyOf(seed)), supplierId('Northwind Components Ltd', 'GB-1234567'));
