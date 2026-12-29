import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';

/**
 * Append-only trail. Every row that carries a txHash renders in the UI as an
 * explorer link — that is what makes the audit trail *verifiable* rather than
 * merely logged.
 *
 * Auditing must never break the action it records, so failures are swallowed.
 */
export async function audit(
  invoiceDbId: string | null,
  actor: string,
  action: string,
  detail?: unknown,
  txHash?: string | null,
  ledger?: number | null,
): Promise<void> {
  try {
    await prisma.auditEntry.create({
      data: {
        invoiceDbId,
        actor,
        action,
        detail: (detail ?? undefined) as Prisma.InputJsonValue | undefined,
        txHash: txHash ?? null,
        ledger: ledger ?? null,
      },
    });
  } catch {
    /* never let the audit trail fail the request it is describing */
  }
}
