// Used by seed.sh. Reads the auditor's secret key from stdin, or makes a new one
// if there is none, and prints one line:
//   <secret key, hex> <public key, hex>
// The secret goes through pipes only, so it never shows up in a process list.
//
// The public key is secret * H on the Grumpkin curve, y^2 = x^3 - 17. H is the
// fixed point from OpenZeppelin's confidential token, version 0.8.0.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const P = 0x30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001n;
const H = [
  0x054aa86a73cb8a34525e5bbed6e43ba1198e860f5f3950268f71df4591bde402n,
  0x209dcfbf2cfb57f9f6046f44d71ac6faf87254afc7407c04eb621a6287cac126n,
];

const mod = (n) => ((n % P) + P) % P;
function power(base, exponent) {
  let result = 1n;
  for (base = mod(base); exponent > 0n; exponent >>= 1n, base = (base * base) % P)
    if (exponent & 1n) result = (result * base) % P;
  return result;
}
const divide = (a, b) => mod(a * power(b, P - 2n));

function add(a, b) {
  if (!a) return b;
  if (!b) return a;
  const [x1, y1] = a;
  const [x2, y2] = b;
  if (x1 === x2 && mod(y1 + y2) === 0n) return null;
  const slope = x1 === x2 ? divide(3n * x1 * x1, 2n * y1) : divide(y2 - y1, x2 - x1);
  const x = mod(slope * slope - x1 - x2);
  return [x, mod(slope * (x1 - x) - y1)];
}
function multiply(scalar, point) {
  let result = null;
  for (; scalar > 0n; scalar >>= 1n, point = add(point, point))
    if (scalar & 1n) result = add(result, point);
  return result;
}

const hex = (n) => n.toString(16).padStart(64, '0');
const input = readFileSync(0, 'utf8').trim();
// 64 random bytes, so the remainder is as good as evenly spread
const secret = input ? BigInt(`0x${input}`) : BigInt(`0x${randomBytes(64).toString('hex')}`) % P;
if (secret <= 0n || secret >= P) throw new Error('The auditor key is out of range');
console.log(hex(secret), multiply(secret, H).map(hex).join(''));
