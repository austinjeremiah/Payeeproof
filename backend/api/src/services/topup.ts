import { EXTERNAL } from '@payeeproof/contract-clients';
import { buyerKeypair } from '../chain.js';
import { formatDisplay } from '../money.js';
import { publish } from '../stream.js';
import { audit } from './audit.js';
import { burnForStellar } from './cctp-burn.js';
import { canReceiveCctpUsdc, fetchAttestation, mintAndForward } from './cctp.js';
import { convertHolding } from './fx.js';

/**
 * Where the money comes from when Stellar runs out.
 *
 * A treasury holds dollars in more than one place. When an invoice is due and
 * the Stellar side cannot cover it, the answer is not to wake somebody at
 * midnight; it is to move the dollars that already exist on another chain.
 *
 * This is what CCTP is for in this project. Not a page with a text box for
 * pasting transaction hashes, which is what it was: the step autopilot takes
 * when it is short, between deciding to pay and paying.
 *
 * It fails safe. Every way this can go wrong ends with the invoice unpaid and
 * waiting for a person, which is exactly where a shortfall left it before.
 */

/** Circle attests a fast transfer in about thirty seconds; allow for a slow day. */
const ATTEST_TIMEOUT_MS = 180_000;
const ATTEST_POLL_MS = 6_000;

export interface TopUpResult {
  topped: boolean;
  amountMinor?: string;
  burnTx?: string;
  mintTx?: string;
  reason: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Bring `shortfallMinor` of USDC over from an EVM chain and make it spendable.
 *
 * What CCTP mints is Circle's USDC, which is a different asset from the test
 * USDC invoices settle in: same code, different issuer, and Stellar treats
 * them as unrelated. So arriving is not the same as being able to pay, and
 * the last step converts one into the other.
 */
export async function topUpFromEvm(params: {
  shortfallMinor: bigint;
  invoiceDbId?: string;
}): Promise<TopUpResult> {
  const owner = buyerKeypair().publicKey();

  if (!process.env.EVM_PRIVATE_KEY && !process.env.BASE_SEPOLIA_PRIVATE_KEY) {
    return { topped: false, reason: 'no EVM account is configured to bring dollars from' };
  }
  if (!(await canReceiveCctpUsdc(owner).catch(() => false))) {
    return { topped: false, reason: "the buyer cannot hold Circle's USDC" };
  }

  // Bring a little extra. Crossing a chain for the exact shortfall means
  // crossing again for the next invoice.
  const bring = params.shortfallMinor + params.shortfallMinor / 10n;

  let burn;
  try {
    burn = await burnForStellar({ amountMinor: bring, recipientStrkey: owner, speed: 'fast' });
  } catch (e) {
    return { topped: false, reason: `could not burn on the source chain: ${(e as Error).message}` };
  }
  await publish('crosschain.burned', {
    invoiceId: params.invoiceDbId ?? null,
    txHash: burn.txHash,
    amountMinor: burn.amountMinor,
    sourceChain: burn.sourceChain,
    speed: burn.speed,
  });

  // Circle signs the message once it is satisfied the burn is final.
  const until = Date.now() + ATTEST_TIMEOUT_MS;
  let attested: Awaited<ReturnType<typeof fetchAttestation>> | null = null;
  while (Date.now() < until) {
    const a = await fetchAttestation(burn.txHash).catch(() => null);
    if (a?.state === 'complete' && a.message && a.attestation) {
      attested = a;
      break;
    }
    await sleep(ATTEST_POLL_MS);
  }
  if (!attested?.message || !attested.attestation) {
    // The dollars are not lost, only not here yet: the same hash mints later.
    return {
      topped: false,
      burnTx: burn.txHash,
      reason: `burned on ${burn.sourceChain}, but Circle has not attested it yet`,
    };
  }
  await publish('crosschain.attested', { invoiceId: params.invoiceDbId ?? null, txHash: burn.txHash });

  let mint;
  try {
    mint = await mintAndForward({ message: attested.message, attestation: attested.attestation });
  } catch (e) {
    return {
      topped: false,
      burnTx: burn.txHash,
      reason: `attested, but minting on Stellar failed: ${(e as Error).message}`,
    };
  }
  await publish('crosschain.minted', {
    invoiceId: params.invoiceDbId ?? null,
    txHash: mint.txHash,
    amountMinor: mint.amountMinor,
  });

  // Arrived, but as Circle's USDC, which is not the asset invoices settle in.
  // Arriving and being able to pay are different things.
  const swapped = await convertHolding({
    code: 'USDC',
    fromIssuer: EXTERNAL.circle_usdc_issuer,
    invoiceDbId: params.invoiceDbId,
  }).catch((e: unknown) => {
    console.error('[topup] bridged dollars did not convert:', (e as Error).message);
    return null;
  });
  if (swapped?.converted) console.log(`[topup] ${swapped.reason}`);

  await audit(params.invoiceDbId ?? null, 'treasury-agent', 'treasury_topped_up', {
    amountMinor: mint.amountMinor,
    sourceChain: burn.sourceChain,
    burnTx: burn.txHash,
  }, mint.txHash);

  return {
    topped: true,
    amountMinor: mint.amountMinor,
    burnTx: burn.txHash,
    mintTx: mint.txHash,
    reason:
      `brought ${formatDisplay(BigInt(mint.amountMinor))} over from ` +
      `${burn.sourceChain} because Stellar was short`,
  };
}

/** Which EVM chain the dollars would come from, for the UI to say so. */
export const topUpSource = () =>
  (process.env.CCTP_SOURCE_CHAIN ?? 'ethereum-sepolia') as string;

export const bridgedUsdcIssuer = EXTERNAL.circle_usdc_issuer;
