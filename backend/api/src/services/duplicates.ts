import type { Invoice } from '@prisma/client';
import { prisma } from '../db.js';

/**
 * Another copy of this invoice that was already paid, or null.
 *
 * Compares supplier and number only. The hash on-chain also covers the payout
 * address, so a copy with a new address is a new invoice to the contracts. Once
 * the supplier really moves to that address, only this check stops a second payment.
 */
export function paidCopyOf(inv: Pick<Invoice, 'id' | 'supplierId' | 'invoiceNumber'>, supplierId = inv.supplierId) {
  if (!supplierId || !inv.invoiceNumber) return null;
  return prisma.invoice.findFirst({
    where: {
      supplierId,
      invoiceNumber: { equals: inv.invoiceNumber.trim(), mode: 'insensitive' },
      status: 'SETTLED',
      id: { not: inv.id },
    },
  });
}
