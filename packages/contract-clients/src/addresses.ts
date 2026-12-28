// OWNERSHIP NOTE: this package belongs to Backend A per 00-CONTRACT.md §3.
// Backend B wrote this file (and types.ts/index.ts) as the day-one stub that
// §A3 of BACKEND-A-CONTRACTS.md describes, purely to avoid blocking on an
// import that does not exist yet. Backend A: replace `OURS` usage with the
// generated bindings from `pnpm bindings` as each contract deploys, and feel
// free to overwrite this file outright — nothing here is meant to survive
// contact with the real contracts.
import deployments from '../../../contracts/deployments/testnet.json' with { type: 'json' };

export type Deployments = typeof deployments;

export const NETWORK = {
  passphrase: deployments.passphrase,
  rpcUrl: deployments.rpc,
} as const;

export const EXTERNAL = deployments.external;
export const OURS = deployments.ours;

/** Throws a loud, actionable error if a contract has not been deployed yet. */
export function requireContract(key: keyof typeof OURS): string {
  const id = OURS[key];
  if (!id || id.startsWith('TODO_')) {
    throw new Error(
      `Contract "${key}" is not deployed yet (value: ${id}). ` +
        `Backend A fills this in during its phase. ` +
        `Run with MOCK_CHAIN=true until then.`,
    );
  }
  return id;
}

/** True once a contract id in `ours` has moved past its TODO placeholder. */
export function isDeployed(key: keyof typeof OURS): boolean {
  const id = OURS[key];
  return Boolean(id) && !id.startsWith('TODO_');
}
