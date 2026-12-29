import { isDeployed, requireContract } from '@payeeproof/contract-clients';
import {
  Account,
  Contract,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
} from '@stellar/stellar-sdk';
import { NETWORK_PASSPHRASE, server } from '../chain.js';
import { env } from '../env.js';
import { retryWhenBusy, withTimeout } from '../util/timeout.js';

/**
 * Read-only views of Backend A's contracts.
 *
 * Reads go through simulateTransaction, never a submitted transaction: a
 * simulation costs no fee, is instant, and returns the same value the contract
 * would return on-chain. It is also how we observe a refusal — a failing
 * simulation carrying Error(Contract, #12) is the observable artefact of the
 * on-chain block, because an Err return rolls back its own events.
 */

const SIM_TIMEOUT_MS = 8000;

/** Any G... account works as a simulation source; it is never charged. */
const SIM_SOURCE = 'GDGYBVVEL5XMBH6FDCA2NCGU4J5XG5JP35WLVIKUMBOBEMYMNQHBTIF3';

export interface OnChainSupplier {
  supplierId: string;
  mldsaPublicKey: string | null;
  payoutDestination: string;
  status: 'PENDING' | 'ACTIVE' | 'SUSPENDED';
  nonce: bigint;
  lastChangeAt: Date | null;
}

export class ContractCallError extends Error {
  constructor(
    message: string,
    readonly contractErrorCode: number | null,
  ) {
    super(message);
  }
}

/** Sent, but not confirmed in time. It may still go through. */
export class ChainTimeoutError extends ContractCallError {
  constructor(readonly txHash: string) {
    super(`timed out waiting for ${txHash}`, null);
  }
}

export function contractErrorCode(error: string): number | null {
  const code = error.match(/Error\(Contract,\s*#(\d+)\)/)?.[1];
  return code ? Number(code) : null;
}

export function bytes32(hex: string) {
  const buf = Buffer.from(hex, 'hex');
  if (buf.length !== 32) throw new Error(`expected 32-byte hex, got ${buf.length} bytes`);
  return nativeToScVal(buf, { type: 'bytes' });
}

/** Simulate a read call and return its decoded native value. */
export async function simulateRead<T>(
  contractId: string,
  method: string,
  args: ReturnType<typeof nativeToScVal>[],
): Promise<T> {
  const source = new Account(SIM_SOURCE, '0');
  const tx = new TransactionBuilder(source, {
    fee: '100',
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(30)
    .build();

  const sim = await retryWhenBusy(() =>
    withTimeout(server.simulateTransaction(tx), SIM_TIMEOUT_MS, `${method} simulation`),
  );

  if (rpc.Api.isSimulationError(sim)) {
    throw new ContractCallError(sim.error, contractErrorCode(sim.error));
  }
  const retval = sim.result?.retval;
  if (!retval) throw new ContractCallError(`${method} returned nothing`, null);
  return scValToNative(retval) as T;
}

function normaliseStatus(v: unknown): 'PENDING' | 'ACTIVE' | 'SUSPENDED' {
  // soroban enums decode as a tag string or a one-element array of the tag.
  const tag = Array.isArray(v) ? String(v[0]) : String(v);
  const upper = tag.toUpperCase();
  if (upper.startsWith('SUSP')) return 'SUSPENDED';
  if (upper.startsWith('PEND')) return 'PENDING';
  return 'ACTIVE';
}

function toHex(v: unknown): string | null {
  if (v instanceof Uint8Array) return Buffer.from(v).toString('hex');
  if (Buffer.isBuffer(v)) return v.toString('hex');
  return null;
}

export const registryRead = {
  available(): boolean {
    return !env.MOCK_CHAIN && isDeployed('supplier_registry');
  },

  /** Returns null when the supplier is not on-chain (contract error #4). */
  async getSupplier(supplierIdHex: string): Promise<OnChainSupplier | null> {
    if (!this.available()) return null;
    try {
      const raw = await simulateRead<Record<string, unknown>>(
        requireContract('supplier_registry'),
        'get_supplier',
        [bytes32(supplierIdHex)],
      );
      const lastChange = Number(raw.last_change_at ?? 0);
      return {
        supplierId: toHex(raw.supplier_id) ?? supplierIdHex,
        mldsaPublicKey: (() => {
          const pk = raw.mldsa_public_key;
          return pk instanceof Uint8Array ? Buffer.from(pk).toString('base64url') : null;
        })(),
        payoutDestination: String(raw.payout_destination),
        status: normaliseStatus(raw.status),
        nonce: BigInt(String(raw.nonce ?? 0)),
        lastChangeAt: lastChange > 0 ? new Date(lastChange * 1000) : null,
      };
    } catch (e) {
      // SupplierNotFound is a normal answer, not a failure.
      if (e instanceof ContractCallError && e.contractErrorCode === 4) return null;
      throw e;
    }
  },

  /** The change the supplier signed and the buyer has not approved yet. */
  async getPendingChange(
    supplierIdHex: string,
  ): Promise<{ newDestination: string; nonce: bigint; requestedAt: Date } | null> {
    if (!this.available()) return null;
    const raw = await simulateRead<Record<string, unknown> | null>(
      requireContract('supplier_registry'),
      'get_pending_change',
      [bytes32(supplierIdHex)],
    );
    return raw
      ? {
          newDestination: String(raw.new_destination),
          nonce: BigInt(String(raw.nonce)),
          requestedAt: new Date(Number(raw.requested_at) * 1000),
        }
      : null;
  },

  async getDestination(supplierIdHex: string): Promise<string | null> {
    if (!this.available()) return null;
    try {
      return String(
        await simulateRead<string>(requireContract('supplier_registry'), 'get_destination', [
          bytes32(supplierIdHex),
        ]),
      );
    } catch (e) {
      if (e instanceof ContractCallError && e.contractErrorCode === 4) return null;
      throw e;
    }
  },
};

export const invoiceRead = {
  available(): boolean {
    return !env.MOCK_CHAIN && isDeployed('invoice_registry');
  },

  /** True when invoice_registry already holds this hash — free duplicate detection. */
  async exists(invoiceHashHex: string): Promise<boolean> {
    if (!this.available()) return false;
    try {
      return Boolean(
        await simulateRead<boolean>(requireContract('invoice_registry'), 'exists', [
          bytes32(invoiceHashHex),
        ]),
      );
    } catch {
      // A read failure must not masquerade as "this is a duplicate".
      return false;
    }
  },

  async settled(invoiceHashHex: string): Promise<boolean> {
    const raw = await simulateRead<Record<string, unknown>>(
      requireContract('invoice_registry'),
      'get_invoice',
      [bytes32(invoiceHashHex)],
    );
    return Boolean(raw.settled);
  },
};
