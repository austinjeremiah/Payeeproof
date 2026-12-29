import {
  Account,
  Contract,
  TransactionBuilder,
  rpc,
  scValToNative,
  type Keypair,
  type xdr,
} from '@stellar/stellar-sdk';
import { NETWORK_PASSPHRASE, buyerKeypair, platformKeypair, server } from '../chain.js';
import { retryWhenBusy, withTimeout } from '../util/timeout.js';
import { ChainTimeoutError, ContractCallError, contractErrorCode } from './chain-read.js';

const BASE_FEE = '1000000'; // 0.1 XLM ceiling; simulation sets the real resource fee
const SUBMIT_TIMEOUT_MS = 60_000;
const POLL_MS = 1200;

export interface SubmitResult {
  txHash: string;
  ledger: number;
  /** What the contract returned, decoded. */
  returned: unknown;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Every transaction uses its account's next sequence number, so two sent at the
// same moment would collide and one would be lost. Each account sends in turn.
const lastJob = new Map<string, Promise<unknown>>();

export function inTurn<T>(account: string, job: () => Promise<T>): Promise<T> {
  const mine = (lastJob.get(account) ?? Promise.resolve()).then(job);
  lastJob.set(account, mine.catch(() => {}));
  return mine;
}

/** Build, simulate, sign and submit one contract call, and wait for the result. */
export function submitAs(
  signer: Keypair,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
): Promise<SubmitResult> {
  return inTurn(signer.publicKey(), async () => {
    for (let attempt = 1; ; attempt++) {
      const result = await submitOnce(signer, contractId, method, args);
      if (result !== 'bad sequence') return result;
      // The RPC node had not seen this account's previous transaction yet.
      if (attempt === 4) throw new ContractCallError(`${method}: sequence number still taken`, null);
      await sleep(2500);
    }
  });
}

/** The admin of the contracts: registers suppliers and records invoices. */
export const submitWithPlatformKey = (id: string, method: string, args: xdr.ScVal[]) =>
  submitAs(platformKeypair(), id, method, args);

/** The company that pays: approves invoices and address changes, and sends the money. */
export const submitWithBuyerKey = (id: string, method: string, args: xdr.ScVal[]) =>
  submitAs(buyerKeypair(), id, method, args);

async function submitOnce(
  signer: Keypair,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
): Promise<SubmitResult | 'bad sequence'> {
  // getAccount returns a GetAccountResponse, not an Account. Wrapping it is
  // not optional: TransactionBuilder would otherwise build with sequence 0 and
  // fail with tx_bad_seq, which looks nothing like the real cause.
  const src = await retryWhenBusy(() => server.getAccount(signer.publicKey()));
  const tx = new TransactionBuilder(new Account(src.accountId(), src.sequenceNumber()), {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(180)
    .build();

  const sim = await retryWhenBusy(() =>
    withTimeout(server.simulateTransaction(tx), 15_000, `${method} simulation`),
  );
  if (rpc.Api.isSimulationError(sim)) {
    throw new ContractCallError(sim.error, contractErrorCode(sim.error));
  }

  // assembleTransaction applies the footprint and resource fee simulation
  // computed; signing must happen after that, never before.
  const prepared = rpc.assembleTransaction(tx, sim).build();
  prepared.sign(signer);

  const deadline = Date.now() + SUBMIT_TIMEOUT_MS;
  let sent = await retryWhenBusy(() => server.sendTransaction(prepared));
  while (sent.status === 'TRY_AGAIN_LATER' && Date.now() < deadline) {
    await sleep(POLL_MS);
    sent = await retryWhenBusy(() => server.sendTransaction(prepared));
  }
  if (sent.status === 'ERROR') {
    const detail = JSON.stringify(sent.errorResult);
    if (/bad_?seq/i.test(detail)) return 'bad sequence';
    throw new ContractCallError(`send failed: ${detail}`, null);
  }

  while (Date.now() < deadline) {
    const got = await retryWhenBusy(() => server.getTransaction(sent.hash));
    if (got.status === 'SUCCESS') {
      return {
        txHash: sent.hash,
        ledger: got.ledger,
        returned: got.returnValue ? scValToNative(got.returnValue) : null,
      };
    }
    if (got.status === 'FAILED') {
      const detail = JSON.stringify(got.resultXdr ?? {});
      throw new ContractCallError(`transaction ${sent.hash} failed: ${detail}`, contractErrorCode(detail));
    }
    await sleep(POLL_MS);
  }
  throw new ChainTimeoutError(sent.hash);
}
