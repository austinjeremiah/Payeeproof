/**
 * Seeds the demo world: Northwind Components and its payment policy.
 *
 * Invoices are deliberately NOT seeded — a judge should watch the extraction
 * and screening pipeline run on a real upload, not find pre-cooked rows.
 */
import { supplierId } from '@payeeproof/mldsa';
import { PrismaClient } from '@prisma/client';
import { config as loadDotenv } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// tsx does not read .env, and ours lives at the repo root (00-CONTRACT §6).
loadDotenv({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../../../.env') });

const prisma = new PrismaClient();

const LEGAL_NAME = 'Northwind Components Ltd';
const TAX_ID = 'GB-1234567';

// From backend/contracts/deployments/identities.md (Backend A).
const GOOD_DESTINATION = 'GB74GYKRVFTUQHZ4EHELX37CVEE2SJ6GIOS2G3KF75CBESEPDK3E4ZG5';

async function main() {
  const sid = supplierId(LEGAL_NAME, TAX_ID);

  const supplier = await prisma.supplier.upsert({
    where: { supplierId: sid },
    update: {
      legalName: LEGAL_NAME,
      taxId: TAX_ID,
      payoutDestination: GOOD_DESTINATION,
      status: 'ACTIVE',
    },
    create: {
      supplierId: sid,
      legalName: LEGAL_NAME,
      taxId: TAX_ID,
      payoutDestination: GOOD_DESTINATION,
      metadataHash: '00'.repeat(32),
      status: 'ACTIVE',
      onChain: false,
    },
  });

  await prisma.policy.upsert({
    where: { supplierDbId: supplier.id },
    update: {},
    create: {
      supplierDbId: supplier.id,
      // 10,000 USDC ceiling at 7 decimals, matching the on-chain policy
      // Backend A seeded in payment_policy.set_policy.
      maxAmountMinor: 100_000_000_000n,
      allowedCurrencies: ['USDC'],
      cooldownSecs: 3600,
    },
  });

  console.log(`seeded supplier ${LEGAL_NAME}`);
  console.log(`  supplier_id        ${sid}`);
  console.log(`  payout_destination ${GOOD_DESTINATION}`);
  console.log(`  policy             10,000 USDC max, [USDC], 3600s cooldown`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
