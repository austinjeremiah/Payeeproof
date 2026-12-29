/**
 * Generate and verify a po_range proof.
 *
 *   pnpm -F @payeeproof/prover prove
 *
 * Proves the demo invoice's $5,000.00 sits inside a $1,000–$10,000 purchase
 * order band, without the proof revealing the amount.
 */
import { destroy, provePoRange, verifyLocally } from './index.js';

const AMOUNT = 50_000_000_000n; // $5,000.00 at 7 decimals
const PO_MIN = 10_000_000_000n; // $1,000.00
const PO_MAX = 100_000_000_000n; // $10,000.00
const INVOICE_HASH =
  process.argv[2] ?? '06aaba9dd0cdc25ee357d7489464f098ba7856c95407602f1966c2a074bc8c27';

async function main() {
  console.log('circuit : po_range (amount within purchase order, amount stays private)');
  console.log('invoice :', INVOICE_HASH);
  console.log('band    : 1,000.00 – 10,000.00 USDC');
  console.log('amount  : 5,000.00 USDC  (private — never in the public inputs)\n');

  const bundle = await provePoRange({
    amountMinor: AMOUNT,
    blinding: 12345n,
    invoiceHashHex: INVOICE_HASH,
    poMinMinor: PO_MIN,
    poMaxMinor: PO_MAX,
  });

  console.log('proof generated');
  console.log('  bytes        :', bundle.proofBytes);
  console.log('  took         :', bundle.ms, 'ms');
  console.log('  commitment   :', bundle.commitment);
  console.log('  publicInputs :', bundle.publicInputs.length);
  for (const [i, p] of bundle.publicInputs.entries()) console.log(`    [${i}] ${p}`);

  const ok = await verifyLocally(bundle);
  console.log('\nlocal verification:', ok ? 'PASS' : 'FAIL');

  // The amount must not be recoverable from what we publish.
  const leaked = bundle.publicInputs.some(
    (p) => BigInt(p) === AMOUNT,
  );
  console.log('amount leaked in public inputs:', leaked ? 'YES — BUG' : 'no');

  await destroy();
  process.exit(ok && !leaked ? 0 : 1);
}

main().catch(async (e) => {
  console.error('prover failed:', (e as Error).message);
  await destroy().catch(() => {});
  process.exit(1);
});
