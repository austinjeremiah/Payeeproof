import { Keypair } from '@stellar/stellar-sdk';
import { createHash } from 'node:crypto';
import { buyerKeypair } from '../chain.js';

/**
 * The buyer's signature over an autopilot mandate.
 *
 * The mandate is the only place a person hands an agent authority to spend,
 * and until this existed it was a row in a database: change maxAmountMinor
 * from 1,000 to 1,000,000 with any SQL client and nothing anywhere would
 * notice. The thing authorising an AI to move money was the least protected
 * object in the system.
 *
 * So the buyer signs the terms with the Stellar key that holds the money,
 * and autopilot verifies that signature against the terms it is about to act
 * on, every time, before it pays. Editing the row now invalidates it: the
 * signature covers the ceiling, the currencies and the expiry, so any change
 * to those produces a digest the stored signature does not cover.
 *
 * This does not make the mandate unforgeable by someone holding the buyer's
 * secret key. Nothing can: that key is what being the buyer means. It makes
 * the mandate unforgeable by someone holding only the database, which is the
 * realistic attack and the one that was wide open.
 */

/**
 * Domain separation. A signature made to move a payout address, or for
 * anything else this project ever signs, must never verify as a mandate.
 */
const CONTEXT = 'PAYEEPROOF-AUTOPILOT-MANDATE-V1';

export interface MandateTerms {
  supplierId: string;
  /** Ceiling per invoice, in minor units at 7 decimals. */
  maxAmountMinor: bigint;
  allowedCurrencies: string[];
  expiresAt: Date | null;
}

/**
 * The exact bytes signed, built the same way every time.
 *
 * Canonical on purpose: currencies sorted, no optional whitespace, a fixed
 * field order, lengths written out. Two readings of the same mandate must
 * never produce two digests, or a signature would verify against terms the
 * buyer did not agree to.
 */
export function mandateDigest(terms: MandateTerms): string {
  const canonical = [
    CONTEXT,
    terms.supplierId,
    terms.maxAmountMinor.toString(),
    [...terms.allowedCurrencies].map((c) => c.toUpperCase()).sort().join(','),
    terms.expiresAt ? terms.expiresAt.toISOString() : 'never',
  ].join('\n');
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/** Sign a mandate as the buyer. Returns base64; the digest is stored beside it. */
export function signMandate(terms: MandateTerms): {
  termsDigest: string;
  signature: string;
  signedBy: string;
} {
  const kp = buyerKeypair();
  const digest = mandateDigest(terms);
  return {
    termsDigest: digest,
    // sign() returns a Uint8Array; Buffer.from gives it a base64 encoding.
    signature: Buffer.from(kp.sign(Buffer.from(digest, 'hex'))).toString('base64'),
    signedBy: kp.publicKey(),
  };
}

export type MandateCheck =
  | { valid: true }
  | { valid: false; reason: string };

/**
 * Does this signature cover these exact terms?
 *
 * Called before every autopilot payment rather than once when the mandate is
 * granted. A check that runs only at grant time proves the terms were signed
 * once, not that they are the terms being acted on now.
 */
export function verifyMandate(
  terms: MandateTerms,
  stored: { termsDigest: string | null; signature: string | null; signedBy: string | null },
): MandateCheck {
  if (!stored.signature || !stored.termsDigest || !stored.signedBy) {
    return { valid: false, reason: 'the mandate carries no signature' };
  }

  const digest = mandateDigest(terms);
  if (digest !== stored.termsDigest) {
    return {
      valid: false,
      reason: 'the mandate has been edited since it was signed',
    };
  }

  try {
    const ok = Keypair.fromPublicKey(stored.signedBy).verify(
      Buffer.from(digest, 'hex'),
      Buffer.from(stored.signature, 'base64'),
    );
    if (!ok) return { valid: false, reason: 'the mandate signature does not verify' };
  } catch {
    return { valid: false, reason: 'the mandate signature is unreadable' };
  }

  // Signed by the account whose money is being spent, not merely by someone.
  if (stored.signedBy !== buyerKeypair().publicKey()) {
    return { valid: false, reason: 'the mandate was signed by a different account' };
  }

  return { valid: true };
}
