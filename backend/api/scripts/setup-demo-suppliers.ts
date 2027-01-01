/**
 * Bind each demo supplier to the address it invoices from and the currency it
 * settles in.
 *
 * Neither fact is on-chain, because neither authorises anything. The payout
 * address is the only thing that does, and it lives in the registry behind an
 * ML-DSA signature. These two only narrow what an ordinary invoice from this
 * supplier looks like: mail from somewhere else is still read, and an invoice
 * in the wrong currency is still screened, they are just no longer ordinary.
 *
 *   SENDER=someone@example.com pnpm -F @payeeproof/api setup:suppliers
 */
import { prisma } from '../src/db.js';

const SENDER = process.env.SENDER ?? process.env.DEMO_SENDER_EMAIL ?? 'austinjeremiah04@gmail.com';

const TERMS: Array<{ match: string; contactEmail: string; preferredCurrency: string }> = [
  { match: 'Northwind', contactEmail: SENDER, preferredCurrency: 'USDC' },
  { match: 'Orbital', contactEmail: SENDER, preferredCurrency: 'EURC' },
];

async function main() {
  for (const t of TERMS) {
    const row = await prisma.supplier.findFirst({
      where: { legalName: { contains: t.match, mode: 'insensitive' } },
    });
    if (!row) {
      console.log(`  no supplier matching "${t.match}" — skipping`);
      continue;
    }
    await prisma.supplier.update({
      where: { id: row.id },
      data: { contactEmail: t.contactEmail, preferredCurrency: t.preferredCurrency },
    });
    console.log(`  ${row.legalName}: invoices from ${t.contactEmail}, settles in ${t.preferredCurrency}`);
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
