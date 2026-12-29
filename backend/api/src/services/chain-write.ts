import {
  Contract,
  TransactionBuilder,
  rpc,
  type xdr,
  Account,
} from '@stellar/stellar-sdk';
import { NETWORK_PASSPHRASE, platformKeypair, server } from '../chain.js';
import { withTimeout } from '../util/timeout.js';
import { ContractCallError } from './chain-read.js';

const BASE_FEE = '1000000'; // 0.1 XLM ceiling; simulation sets the real resource fee
const SUBMIT_TIMEOUT_MS = 60_000;

export interface SubmitResult {
  txHash: string;
  ledger: number;
}

/**
 * Build, simulate, sign with the platform key and submit a contract call.
 *
 * Used for invocations the PLATFORM authorises — notably
 * request_destination_change, where the supplier has no Stellar account at all
 * and the ML-DSA-65 signature inside the arguments *is* the authorization.
 * Invocations that need the buyer's passkey go through auth-flow.ts instead.
 */
export async function submitWithPlatformKey(
  contractId: string,
  method: string,
  args: xdr.ScVal[],
): Promise<SubmitResult> {
  const payer = platformKeypair();

  // getAccount returns a GetAccountResponse, not an Account. Wrapping it is
  // not optional: TransactionBuilder would otherwise build with sequence 0 and
  // fail with tx_bad_seq, which looks nothing like the real cause.
  const src = await server.getAccount(payer.publicKey());
  const account = new Account(src.accountId(), src.sequenceNumber());

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(180)
    .build();

  const sim = await withTimeout(
    server.simulateTransaction(tx),
    15_000,
    `${method} simulation`,
  );
  if (rpc.Api.isSimulationError(sim)) {
    const code = sim.error.match(/Error\(Contract,\s*#(\d+)\)/)?.[1];
    throw new ContractCallError(sim.error, code ? Number(code) : null);
  }

  // assembleTransaction applies the footprint and resource fee simulation
  // computed; signing must happen after that, never before.
  const prepared = rpc.assembleTransaction(tx, sim).build();
  prepared.sign(payer);

  const sent = await server.sendTransaction(prepared);
  if (sent.status === 'ERROR') {
    throw new ContractCallError(
      `send failed: ${JSON.stringify(sent.errorResult)}`,
      null,
    );
  }

  const deadline = Date.now() + SUBMIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const got = await server.getTransaction(sent.hash);
    if (got.status === 'SUCCESS') {
      return { txHash: sent.hash, ledger: got.ledger };
    }
    if (got.status === 'FAILED') {
      const detail = JSON.stringify(got.resultXdr ?? {});
      const code = detail.match(/Error\(Contract,\s*#(\d+)\)/)?.[1];
      throw new ContractCallError(
        `transaction ${sent.hash} failed: ${detail}`,
        code ? Number(code) : null,
      );
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
  throw new ContractCallError(`timed out waiting for ${sent.hash}`, null);
}
