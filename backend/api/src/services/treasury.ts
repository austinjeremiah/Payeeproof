import { EXTERNAL, requireContract } from '@payeeproof/contract-clients';
import { Address, nativeToScVal } from '@stellar/stellar-sdk';
import { buyerKeypair } from '../chain.js';
import { prisma } from '../db.js';
import { audit } from './audit.js';
import { ContractCallError, simulateRead } from './chain-read.js';
import { submitWithBuyerKey } from './chain-write.js';
import { usdcSac } from './mpp.js';

/**
 * The buyer's idle money, lent to Blend through our treasury_adapter.
 *
 * Blend's testnet pool takes XLM and Blend's own test USDC, not the USDC that
 * pays our invoices. So the app lends XLM.
 */
export const LEND_CURRENCY = 'XLM';
const LEND_ASSET = EXTERNAL.blend_xlm;
const POOL = EXTERNAL.blend_testnet_pool_v2;

/** Kept back for Stellar's minimum balance and transaction fees: 10 XLM. */
const KEEP_MINOR = 100_000_000n;

const address = (a: string) => new Address(a).toScVal();
const max0 = (n: bigint) => (n > 0n ? n : 0n);

const balanceOf = async (token: string, owner: string) =>
  BigInt(await simulateRead<bigint>(token, 'balance', [address(owner)]));

/**
 * What the buyer can actually pay an invoice with, right now.
 *
 * Autopilot asks before it decides. A payment it cannot fund does not fail
 * safely: the chain refuses the transfer, the invoice lands in
 * SETTLEMENT_FAILED, and a person has to go and unstick it — strictly worse
 * than the HOLD that any other shortfall produces.
 */
export const spendableUsdc = async (owner: string) => balanceOf(usdcSac(), owner);

const lentValue = async (owner: string) =>
  BigInt(
    await simulateRead<bigint>(requireContract('treasury_adapter'), 'balance', [
      address(owner),
      address(LEND_ASSET),
    ]),
  );

export interface Reserve {
  config: { index: number; util: number; r_base: number; r_one: number; r_two: number; r_three: number };
  data: { b_rate: bigint; b_supply: bigint; d_rate: bigint; d_supply: bigint; ir_mod: bigint };
}

/** What a lender earns per year, as a fraction. Blend's own interest curve, without compounding. */
export function supplyRate({ config, data }: Reserve, backstopRate: number): number {
  const supplied = Number(data.b_supply) * Number(data.b_rate);
  if (!supplied) return 0;
  const used = (Number(data.d_supply) * Number(data.d_rate)) / supplied;
  const [target, base, one, two, three] = [
    config.util, config.r_base, config.r_one, config.r_two, config.r_three,
  ].map((n) => n / 1e7) as [number, number, number, number, number];
  const modifier = Number(data.ir_mod) / 1e7;

  let borrowRate: number;
  if (used <= target) borrowRate = modifier * (base + one * (used / target));
  else if (used <= 0.95) borrowRate = modifier * (base + one + two * ((used - target) / (0.95 - target)));
  else borrowRate = modifier * (base + one + two) + three * ((used - 0.95) / 0.05);

  return borrowRate * used * (1 - backstopRate / 1e7);
}

/**
 * The kinds of TreasuryEvent that move principal. Yield is inferred as the
 * gap between the position's value and this sum, so a movement missing from
 * here is not merely uncounted — it is reported as profit. Record WHO moved
 * money in `meta`, never by inventing a kind: a run where the agent's sweep
 * was filed as `autopilot_supply` left 8,979 XLM of principal outside this
 * list and the API called it earnings.
 */
export const MOVEMENT_KINDS = ['opening', 'supply', 'withdraw'] as const;

/** What was put in and not yet taken out, going by our own records. */
async function principal(): Promise<bigint | null> {
  const events = await prisma.treasuryEvent.findMany({
    where: { kind: { in: [...MOVEMENT_KINDS] } },
    orderBy: { createdAt: 'asc' },
  });
  if (!events.length) return null;
  return events.reduce(
    (sum, e) => (e.kind === 'withdraw' ? max0(sum - e.amountMinor) : sum + e.amountMinor),
    0n,
  );
}

export async function readTreasury() {
  const owner = buyerKeypair().publicKey();
  const [usdc, xlm, value, reserve, pool, positions, putIn] = await Promise.all([
    balanceOf(usdcSac(), owner),
    balanceOf(LEND_ASSET, owner),
    lentValue(owner),
    simulateRead<Reserve>(POOL, 'get_reserve', [address(LEND_ASSET)]),
    simulateRead<{ bstop_rate: number }>(POOL, 'get_config', []),
    simulateRead<{ supply: Record<string, bigint> }>(POOL, 'get_positions', [address(owner)]),
    principal(),
  ]);
  const earned = putIn === null ? 0n : max0(value - putIn);

  return {
    owner,
    balances: [
      { currency: 'USDC', amountMinor: usdc.toString() },
      { currency: LEND_CURRENCY, amountMinor: xlm.toString() },
    ],
    lendCurrency: LEND_CURRENCY,
    lendableMinor: max0(xlm - KEEP_MINOR).toString(),
    blendPosition:
      value > 0n
        ? {
            poolId: POOL,
            currency: LEND_CURRENCY,
            suppliedMinor: (value - earned).toString(),
            earnedMinor: earned.toString(),
            bTokenMinor: String(positions.supply[reserve.config.index] ?? 0n),
          }
        : null,
    yieldApy: supplyRate(reserve, pool.bstop_rate),
  };
}

export class TreasuryAmountError extends Error {}

export async function moveTreasury(kind: 'supply' | 'withdraw', amountMinor: bigint) {
  const owner = buyerKeypair().publicKey();
  const [xlm, value, putIn] = await Promise.all([balanceOf(LEND_ASSET, owner), lentValue(owner), principal()]);
  const limit = kind === 'supply' ? max0(xlm - KEEP_MINOR) : value;
  if (amountMinor <= 0n || amountMinor > limit) {
    throw new TreasuryAmountError(
      `Between 0 and ${limit} (in units of 0.0000001 ${LEND_CURRENCY}) can be moved right now.`,
    );
  }
  // A position from before this database existed is not interest.
  if (putIn === null && value > 0n) {
    await prisma.treasuryEvent.create({ data: { kind: 'opening', amountMinor: value } });
  }

  const { txHash, ledger, returned } = await submitWithBuyerKey(requireContract('treasury_adapter'), kind, [
    address(owner),
    address(LEND_ASSET),
    nativeToScVal(amountMinor, { type: 'i128' }),
  ]).catch((e) => {
    // Blend and the token number their errors too. Those numbers mean other things in our list.
    if (e instanceof ContractCallError && e.contractErrorCode !== null) {
      throw new ContractCallError(e.message, 26);
    }
    throw e;
  });

  const moved = kind === 'withdraw' ? BigInt(String(returned)) : amountMinor;
  await prisma.treasuryEvent.create({ data: { kind, amountMinor: moved, txHash } });
  await audit(null, owner, `treasury_${kind}`, {
    amountMinor: moved.toString(),
    currency: LEND_CURRENCY,
  }, txHash, ledger);
  return { txHash, amountMinor: moved.toString() };
}
