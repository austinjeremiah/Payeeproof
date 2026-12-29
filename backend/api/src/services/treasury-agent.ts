import { prisma } from '../db.js';
import { publish } from '../stream.js';
import { audit } from './audit.js';
import { moveTreasury, readTreasury } from './treasury.js';

/**
 * The treasury agent.
 *
 * "Earns yield" has to mean something more than two buttons. After each
 * settlement this puts idle reserve asset to work and keeps a float liquid.
 * Nobody clicks anything.
 *
 * It manages the LENDING asset (XLM), which is not the asset invoices are
 * paid in (USDC). So the float it keeps is an operating cushion for fees and
 * for the next supply or withdraw — it is not, and must not be described as,
 * money set aside to pay an invoice.
 *
 * It is deliberately boring arithmetic, not a model: moving a treasury is not
 * a judgement call, and a language model has no business doing it.
 */

/**
 * Float to leave liquid in the lending asset, on top of the ~10 XLM chain
 * reserve that `lendableMinor` already nets out. Enough to cover fees and a
 * recall without a round trip.
 */
const BUFFER_MINOR = 10_000_000_000n; // 1,000 XLM

/** Do not bother moving dust; each move costs a transaction. */
const MIN_MOVE_MINOR = 1_000_000_000n; // 100 XLM

export interface SweepResult {
  moved: boolean;
  amountMinor?: string;
  txHash?: string;
  reason: string;
}

/**
 * Put anything above the working buffer to work.
 *
 * Called after a settlement, so idle money starts earning the moment it stops
 * being needed.
 */
export async function sweepSurplus(): Promise<SweepResult | null> {
  const position = await readTreasury().catch(() => null);
  if (!position) return null;

  // lendableMinor is what can be supplied right now, after the chain reserve.
  const spendable = BigInt(position.lendableMinor ?? '0');
  if (spendable <= BUFFER_MINOR) {
    return { moved: false, reason: 'balance is at or below the working float' };
  }

  const surplus = spendable - BUFFER_MINOR;
  if (surplus < MIN_MOVE_MINOR) {
    return { moved: false, reason: 'surplus is too small to be worth a transaction' };
  }

  // moveTreasury already records the movement; a second row would count the
  // sweep twice. Mark whose it was in `meta` and leave `kind` alone — the
  // kind is what principal() sums, and a row filed under a new kind drops out
  // of that sum and is reported as yield. See MOVEMENT_KINDS in treasury.ts.
  const { txHash } = await moveTreasury('supply', surplus);
  await prisma.treasuryEvent.updateMany({
    where: { txHash, kind: 'supply' },
    data: { meta: { by: 'autopilot', float: BUFFER_MINOR.toString() } },
  });
  await audit(null, 'treasury-agent', 'treasury_swept', {
    amountMinor: surplus.toString(),
    keptFloat: BUFFER_MINOR.toString(),
  }, txHash);
  await publish('treasury.swept', { amountMinor: surplus.toString(), txHash });

  return { moved: true, amountMinor: surplus.toString(), txHash, reason: 'surplus put to work' };
}

/**
 * Pull back from Blend until `neededMinor` of the lending asset is liquid
 * again — for a fee spike or a planned outlay in that asset. It does not fund
 * invoice payments; those settle in USDC, which this agent never lends.
 */
export async function ensureLiquidity(neededMinor: bigint): Promise<SweepResult | null> {
  const position = await readTreasury().catch(() => null);
  if (!position) return null;

  const spendable = BigInt(position.lendableMinor ?? '0');
  if (spendable >= neededMinor) {
    return { moved: false, reason: 'enough is already spendable' };
  }

  const shortfall = neededMinor - spendable;
  const supplied = BigInt(position.blendPosition?.suppliedMinor ?? '0');
  if (supplied < shortfall) {
    return { moved: false, reason: 'not enough supplied to cover the shortfall' };
  }

  const { txHash } = await moveTreasury('withdraw', shortfall);
  await prisma.treasuryEvent.updateMany({
    where: { txHash, kind: 'withdraw' },
    data: { meta: { by: 'autopilot', neededMinor: neededMinor.toString() } },
  });
  await audit(null, 'treasury-agent', 'treasury_recalled', { amountMinor: shortfall.toString() }, txHash);
  await publish('treasury.recalled', { amountMinor: shortfall.toString(), txHash });

  return { moved: true, amountMinor: shortfall.toString(), txHash, reason: 'pulled back to cover a payment' };
}
