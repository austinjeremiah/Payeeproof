import { EXTERNAL } from '@payeeproof/contract-clients';
import { nativeToScVal } from '@stellar/stellar-sdk';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { withTimeout } from '../util/timeout.js';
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

/**
 * Poll Circle's attestation API for a burn.
 *
 * ⚠️ A Stellar transaction hash goes in AS-IS, with no `0x` prefix. Adding one
 * returns an empty result that looks exactly like "the attestation is not
 * ready yet", which is a long way to debug.
 */
export async function fetchAttestation(
  sourceTxHash: string,
  sourceDomain: number = STELLAR_DOMAIN,
): Promise<AttestationResult> {
  const hash = sourceTxHash.replace(/^0x/, '');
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
  const raw = Buffer.from(FORWARDER, 'utf8');
  return raw;
}

export interface MintResult {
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
      amountMinor: 0n,
      txHash: res.txHash,
      meta: { messageBytes: message.length, eventNonceKnown: false },
    },
  });

  return res;
}

/** Poll until the attestation is signed, or give up. */
export async function waitForAttestation(
  sourceTxHash: string,
  opts: { attempts?: number; delayMs?: number; sourceDomain?: number } = {},
): Promise<AttestationResult> {
  const attempts = opts.attempts ?? 20;
  const delayMs = opts.delayMs ?? 5_000;
  let last: AttestationResult = { state: 'pending', sourceTxHash };
  for (let i = 0; i < attempts; i++) {
    last = await fetchAttestation(sourceTxHash, opts.sourceDomain);
    if (last.state === 'complete') return last;
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return last;
}
