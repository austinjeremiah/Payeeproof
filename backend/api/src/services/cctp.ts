import { EXTERNAL } from '@payeeproof/contract-clients';
import {
  Asset,
  BASE_FEE,
  Horizon,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
} from '@stellar/stellar-sdk';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { NETWORK_PASSPHRASE, buyerKeypair, platformKeypair } from '../chain.js';
import { withTimeout } from '../util/timeout.js';
import { audit } from './audit.js';
import { submitWithPlatformKey } from './chain-write.js';

/**
 * CCTP V2 — bringing USDC to Stellar from another chain.
 *
 * Circle's attestation service signs a burn on the source chain; that
 * signature plus the raw message is what `mint_and_forward` on the
 * CctpForwarder needs to mint on Stellar.
 *
 * ⚠️ THE UNRECOVERABLE MISTAKE
 * CCTP messages carry a 32-byte payload, so `mintRecipient` is always treated
 * as a CONTRACT. Both `mintRecipient` and `destinationCaller` must be the
 * CctpForwarder address. Putting a user account (G…) or a muxed address (M…)
 * in either field leaves the funds stuck with NO RECOVERY PATH. The real
 * recipient travels in the hook data instead. Everything in this file that
 * constructs those fields says so again at the line that does it.
 */

export const STELLAR_DOMAIN = EXTERNAL.cctp_stellar_domain; // 27
export const FORWARDER = EXTERNAL.cctp_forwarder;

export type AttestationState = 'pending' | 'complete' | 'not_found';

export interface AttestationResult {
  state: AttestationState;
  sourceTxHash: string;
  message?: string;
  attestation?: string;
  eventNonce?: string;
  raw?: unknown;
}

/** Where the USDC can come from: Ethereum, Avalanche, OP, Arbitrum, Base, Polygon and Stellar. */
const SOURCE_DOMAINS = [0, 1, 2, 3, 6, 7, STELLAR_DOMAIN];

/**
 * Look for a burn in Circle's attestation API. A hash doesn't say which chain
 * it is from, so ask about each.
 */
export async function fetchAttestation(sourceTxHash: string): Promise<AttestationResult> {
  const answers = await Promise.allSettled(SOURCE_DOMAINS.map((d) => fetchFrom(d, sourceTxHash)));
  const found = answers.flatMap((a) => (a.status === 'fulfilled' ? [a.value] : []));
  if (!found.length) throw (answers[0] as PromiseRejectedResult).reason;
  return found.find((a) => a.state !== 'not_found') ?? found[0]!;
}

async function fetchFrom(sourceDomain: number, sourceTxHash: string): Promise<AttestationResult> {
  // Stellar hashes are written without 0x, all others with it. The wrong form
  // looks exactly like an attestation that isn't ready.
  const bare = sourceTxHash.replace(/^0x/, '');
  const hash = sourceDomain === STELLAR_DOMAIN ? bare : `0x${bare}`;
  const url =
    `${env.CCTP_ATTESTATION_API}/v2/messages/${sourceDomain}` +
    `?transactionHash=${encodeURIComponent(hash)}`;

  const res = await withTimeout(fetch(url), 15_000, 'cctp attestation');
  if (res.status === 404) return { state: 'not_found', sourceTxHash: hash };
  if (!res.ok) throw new Error(`attestation api ${res.status}: ${await res.text()}`);

  const body = (await res.json()) as {
    messages?: Array<{
      status?: string;
      message?: string;
      attestation?: string;
      eventNonce?: string;
    }>;
  };

  const m = body.messages?.[0];
  if (!m || m.status !== 'complete') {
    return { state: 'pending', sourceTxHash: hash, raw: body };
  }

  // ⚠️ For Stellar-involved messages the address fields inside
  // `decodedMessage`/`decodedMessageBody` come back null. Use the raw `message`
  // hex; do not trust the decoded view.
  return {
    state: 'complete',
    sourceTxHash: hash,
    message: m.message,
    attestation: m.attestation,
    eventNonce: m.eventNonce,
    raw: body,
  };
}

/**
 * Build the hook data that carries the real recipient.
 *
 * Layout: bytes 0–23 zero (reserved), 24–27 version (0), 28–31 the length of
 * the recipient strkey, 32+ the recipient strkey as UTF-8.
 */
export function buildHookData(recipientStrkey: string): Buffer {
  const strkey = Buffer.from(recipientStrkey, 'utf8');
  const head = Buffer.alloc(32); // 0–23 reserved zeros, 24–27 version 0
  head.writeUInt32BE(0, 24); // version
  head.writeUInt32BE(strkey.length, 28); // recipient length
  return Buffer.concat([head, strkey]);
}

/** The forwarder address as the 32-byte value CCTP expects. */
export function forwarderAs32Bytes(): Buffer {
  // Both mintRecipient and destinationCaller must be THIS value. A G… or M…
  // here loses the funds permanently.
  return Buffer.from(StrKey.decodeContract(FORWARDER));
}

/** Where the amount sits in a CCTP V2 message, and one more decimal place: Stellar's USDC has 7, not 6. */
const AMOUNT_OFFSET = 148 + 4 + 32 + 32;
const mintedMinor = (message: Buffer) =>
  message.length < AMOUNT_OFFSET + 32
    ? 0n
    : BigInt(`0x${message.subarray(AMOUNT_OFFSET, AMOUNT_OFFSET + 32).toString('hex')}`) * 10n;

export interface MintResult {
  /** What actually arrived, in Stellar's 7 decimals — burned amount less Circle's fee. */
  amountMinor: string;
  txHash: string;
  ledger: number;
}

/**
 * Call `mint_and_forward(message, attestation)` on the CctpForwarder. The
 * invocation is atomic: any failure reverts the whole thing.
 */
export async function mintAndForward(params: {
  message: string;
  attestation: string;
}): Promise<MintResult> {
  const message = Buffer.from(params.message.replace(/^0x/, ''), 'hex');
  const attestation = Buffer.from(params.attestation.replace(/^0x/, ''), 'hex');

  const res = await submitWithPlatformKey(FORWARDER, 'mint_and_forward', [
    nativeToScVal(message, { type: 'bytes' }),
    nativeToScVal(attestation, { type: 'bytes' }),
  ]);

  await prisma.treasuryEvent.create({
    data: {
      kind: 'cctp_mint',
      amountMinor: mintedMinor(message),
      txHash: res.txHash,
    },
  });
  await audit(null, platformKeypair().publicKey(), 'treasury_cctp_mint', {
    amountMinor: mintedMinor(message).toString(),
    currency: 'USDC',
  }, res.txHash, res.ledger);

  return { ...res, amountMinor: mintedMinor(message).toString() };
}

/**
 * Can `recipient` actually receive the USDC a CCTP mint produces?
 *
 * The forwarder mints **Circle's** USDC, which is a different asset from the
 * test USDC the rest of this demo pays invoices in. A Stellar account must
 * hold a trustline to an asset's issuer before it can be credited, and
 * without one the mint fails deep inside the forwarder with
 * `Error(Contract, #13)` — the Stellar Asset Contract's TrustlineMissing,
 * raised three contracts below the call and nowhere near a message about
 * trustlines. Check before burning: USDC burned for an account that cannot
 * receive it sits unminted until somebody works out why.
 */
export async function canReceiveCctpUsdc(recipient: string): Promise<boolean> {
  const res = await withTimeout(
    fetch(`${env.STELLAR_HORIZON_URL}/accounts/${recipient}`),
    10_000,
    'horizon account',
  );
  if (!res.ok) return false;
  const body = (await res.json()) as {
    balances?: Array<{ asset_issuer?: string }>;
  };
  return (body.balances ?? []).some((b) => b.asset_issuer === EXTERNAL.circle_usdc_issuer);
}

/**
 * Give the buyer a trustline to Circle's USDC, so a CCTP mint can credit it.
 *
 * Idempotent: an account that already trusts the issuer is left alone rather
 * than paying a fee to say so again.
 */
export async function trustCctpUsdc(): Promise<{ added: boolean; txHash?: string; reason: string }> {
  const kp = buyerKeypair();
  if (await canReceiveCctpUsdc(kp.publicKey())) {
    return { added: false, reason: 'already trusted' };
  }

  const server = new Horizon.Server(env.STELLAR_HORIZON_URL);
  const account = await server.loadAccount(kp.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(
      Operation.changeTrust({ asset: new Asset('USDC', EXTERNAL.circle_usdc_issuer) }),
    )
    .setTimeout(60)
    .build();
  tx.sign(kp);
  const res = await server.submitTransaction(tx);
  return { added: true, txHash: res.hash, reason: "the buyer can now hold Circle's USDC" };
}
