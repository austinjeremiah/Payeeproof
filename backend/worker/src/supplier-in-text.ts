import { prisma } from '@payeeproof/api/src/db.js';

/**
 * Deterministic fallback: look for a registered supplier's legal name in the
 * document text. supplierNameRaw comes from the LLM, so without an API key it
 * is null — and the whole pipeline is designed to work without one. Matching
 * on the registry rather than on the document means we never invent a
 * supplier, and an ambiguous match still returns null.
 *
 * Note this deliberately matches on NAME, never on the payout address: a
 * tampered invoice must not be able to identify itself by the attacker's
 * address and thereby dodge BENEFICIARY_MISMATCH.
 */
export async function matchSupplierInText(rawText: string | null) {
  if (!rawText) return null;
  const haystack = rawText.toLowerCase();
  const all = await prisma.supplier.findMany({ include: { policy: true } });
  const hits = all.filter((s) => haystack.includes(s.legalName.toLowerCase()));
  return hits.length === 1 ? hits[0]! : null;
}
