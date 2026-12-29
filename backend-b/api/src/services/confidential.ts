import { OURS, isDeployed } from '@payeeproof/contract-clients';
import {
  ChainClient,
  CircuitProver,
  buildRegisterWitness,
  deriveKeys,
  deriveSk,
  addressToField,
  keypairSigner,
  skSigningMessage,
  submitDeposit,
  submitMerge,
  setUltraHonkBackendLoader,
  submitRegister,
  VERSIONS,
} from 'stellar-confidential-token-sdk';
import { loadCircuit } from 'stellar-confidential-token-sdk/proving/artifacts';
import { UltraHonkBackend } from '@aztec/bb.js';
import { Keypair } from '@stellar/stellar-sdk';
import { NETWORK_PASSPHRASE, platformKeypair } from '../chain.js';
import { env } from '../env.js';

/**
 * Confidential payments: the amount is hidden from the ledger.
 *
 * What this hides, and what it does not — the same three statements appear in
 * the README and must not be softened:
 *
 *  1. Amounts and balances are hidden. **Sender and recipient addresses stay
 *     public**, by design, for compliance.
 *  2. This release's verifier accepts the **non-zero-knowledge** UltraHonk
 *     form, so we do not claim witness hiding.
 *  3. The TypeScript SDK is unaudited and documents open gaps. Testnet only.
 *
 * Order of operations is not obvious and the failure is misleading:
 * register → deposit → **merge** → transfer. A deposit that is never merged
 * is not spendable, and the error reads "insufficient spendable balance"
 * while the total balance looks healthy.
 */

/** The auditor key slot these contracts were deployed with. */
const AUDITOR_ID = 0;

/**
 * The SDK loads bb.js through a pluggable loader because its default import
 * breaks under some bundlers. It breaks under pnpm too: the SDK declares
 * @aztec/bb.js as a dependency, but pnpm's strict node_modules layout leaves
 * it unresolvable from inside the package, and the default loader then hangs
 * forever instead of erroring — 0% CPU, no message. Hand it the copy we
 * already prove with, which is the same pinned 0.87.0.
 */
let loaderInstalled = false;
function installBackendLoader() {
  if (loaderInstalled) return;
  setUltraHonkBackendLoader(async () => UltraHonkBackend as never);
  loaderInstalled = true;
}

export function confidentialAvailable(): boolean {
  return (
    isDeployed('confidential_token') &&
    isDeployed('confidential_verifier') &&
    isDeployed('confidential_auditor')
  );
}

export function versionMatrix() {
  return VERSIONS;
}

function chainClient(): ChainClient {
  return new ChainClient({
    rpcUrl: env.STELLAR_RPC_URL,
    networkPassphrase: NETWORK_PASSPHRASE,
    contracts: {
      token: OURS.confidential_token,
      verifier: OURS.confidential_verifier,
      auditor: OURS.confidential_auditor,
    },
  });
}

/**
 * The confidential secret is derived from a signature over a fixed message,
 * so the same Stellar account always reproduces the same confidential keys
 * without storing another secret.
 */
async function confidentialKeys(account: string, kp: Keypair) {
  const message = skSigningMessage(OURS.confidential_token, account);
  const signature = kp.sign(Buffer.from(message));
  // deriveSk returns addrF = address_to_field(CONTRACT); deriveKeys wants
  // that, not the account's field. Passing the account's compresses to a
  // different curve point and the register proof then fails on-chain with no
  // readable reason.
  const derived = deriveSk(
    new Uint8Array(signature),
    OURS.confidential_token,
    account,
  );
  const keys = deriveKeys(derived.sk, derived.addrF);
  return { sk: derived.sk, keys };
}

export interface ConfidentialRegistration {
  account: string;
  alreadyRegistered: boolean;
  txHash: string | null;
  proofMs?: number;
}

/** register → the account can hold a confidential balance. One proof, once. */
export async function registerConfidential(): Promise<ConfidentialRegistration> {
  const kp = platformKeypair();
  const account = kp.publicKey();
  const client = chainClient();

  if (await client.isRegistered(account)) {
    return { account, alreadyRegistered: true, txHash: null };
  }

  const { keys } = await confidentialKeys(account, kp);
  const signer = keypairSigner(kp.secret(), NETWORK_PASSPHRASE);

  // auditor_id 0 is the registry's first auditor key; fetching it also
  // proves the auditor contract is wired before we spend a proof on it.
  await client.auditorKey(AUDITOR_ID);
  const witness = buildRegisterWitness(keys, account);

  installBackendLoader();
  const started = performance.now();
  const prover = new CircuitProver(await loadCircuit('register'));
  // A RegisterWitness is { inputs, payload }: prove() takes the circuit
  // inputs, and the payload is what the contract call carries.
  const { proof } = await prover.prove(witness.inputs);
  const proofMs = Math.round(performance.now() - started);

  const res = await submitRegister(
    client,
    signer,
    account,
    AUDITOR_ID,
    witness,
    proof,
  );
  return { account, alreadyRegistered: false, txHash: res.hash, proofMs };
}

/**
 * deposit moves public tokens into the confidential balance. No proof circuit
 * is needed for a deposit — the amount is public on the way in; it becomes
 * private once inside.
 */
export async function depositConfidential(amountMinor: bigint) {
  const kp = platformKeypair();
  const account = kp.publicKey();
  const client = chainClient();
  const signer = keypairSigner(kp.secret(), NETWORK_PASSPHRASE);

  const deposit = await submitDeposit(client, signer, account, account, amountMinor);
  // Without this the balance exists but is not spendable, and the later error
  // blames the balance rather than the missing merge.
  const merge = await submitMerge(client, signer, account);

  return { depositTx: deposit.hash, mergeTx: merge.hash };
}

export async function confidentialBalanceOf(account?: string) {
  const client = chainClient();
  const who = account ?? platformKeypair().publicKey();
  const registered = await client.isRegistered(who);
  if (!registered) return { account: who, registered: false };
  const balance = await client.confidentialBalance(who);
  return { account: who, registered: true, balance };
}
