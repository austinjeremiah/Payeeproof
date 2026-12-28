# PAYEEPROOF — BACKEND A: Contracts & Crypto

**Owner: Backend A. Read `00-CONTRACT.md` first.**

You own `contracts/`, `packages/mldsa/`, `packages/contract-clients/` and
`contracts/deployments/testnet.json`. Nobody else writes those. You do not touch
`services/` or `apps/web/`.

Your job in one sentence: **make the chain refuse to pay the wrong address, and
make a post-quantum signature the only way to change where a supplier gets paid.**

Phases are small on purpose. Each one ends with an **Exit check** — a command and
an expected result. Do not start phase N+1 until phase N's exit check passes. If a
phase is blocked, skip to the next *independent* phase (marked ⟂) and come back.

---

## Phase index

| Phase | Title | Gate | ⟂ | Est |
|---|---|---|---|---|
| A0 | Toolchain | — | | 15m |
| A1 | Cargo workspace skeleton | A1 | | 20m |
| A2 | Address book + error codes crate | A2 | | 20m |
| A3 | TypeScript client stubs (unblocks Backend B) | A3 | | 25m |
| A4 | `supplier_registry` — storage, register, reads | A4 | | 50m |
| A5 | **ML-DSA-65 destination change + parity** | A5 | | 70m |
| A6 | `invoice_registry` | A6 | ⟂ | 40m |
| A7 | `payment_policy` + Verdict binding | A7 | | 55m |
| A8 | **`settlement` + the TOCTOU guard** | A8 | | 60m |
| A9 | Noir circuit `po_range` | A9 | ⟂ | 45m |
| A10 | `po_range_verifier` on testnet | A10 | | 40m |
| A11 | `oracle_adapter` (SEP-40) | A11 | ⟂ | 35m |
| A12 | `treasury_adapter` (Blend v2.1) | A12 | ⟂ | 40m |
| A13 | Confidential token suite | A13 | ⟂ | 60m |
| A14 | `deploy_all.sh` + demo seed | A14 | | 45m |

**If the clock bites, the priority order is A4 → A5 → A8 → A7 → A6 → A14 → A10 →
A11 → A12 → A13.** A5 and A8 together are the entire pitch. A13 is the first thing
to cut.

---

## Phase A0 — Toolchain

### A0.1 Install

```bash
# Rust pinned to 1.91.0 — soroban-sdk 30 with testutils requires it
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
rustup toolchain install 1.91.0
rustup default 1.91.0
rustup target add wasm32v1-none --toolchain 1.91.0

# Stellar CLI >= 30.0.1 — required to rebuild against the Protocol 30 SDK
cargo install --locked stellar-cli --version 30.0.1

stellar --version      # expect 30.0.1 or later
rustc --version        # expect 1.91.0
```

> If `cargo install stellar-cli` is slow, use the prebuilt binary from the
> stellar/stellar-cli GitHub releases page instead. Do not proceed on an older CLI
> — a pre-30 CLI cannot upload a WASM built against soroban-sdk 30.

### A0.2 Identities

```bash
stellar network use testnet

stellar keys generate --global payeeproof-admin --network testnet --fund
stellar keys generate --global payeeproof-buyer --network testnet --fund
stellar keys generate --global payeeproof-supplier --network testnet --fund
stellar keys generate --global payeeproof-attacker --network testnet --fund

stellar keys address payeeproof-admin
stellar keys address payeeproof-attacker   # this is DEMO_ATTACKER_DESTINATION
```

Record all four `G...` addresses in `contracts/deployments/identities.md`.

### A0.3 Funding sanity

```bash
curl "https://friendbot.stellar.org/?addr=$(stellar keys address payeeproof-admin)"
```

**Exit check A0:**
```bash
stellar --version && rustc --version && rustup target list --installed | grep wasm32v1-none
```
All three print. Four identities exist and are funded.

---

## Phase A1 — Cargo workspace skeleton

### A1.1 `contracts/Cargo.toml`

```toml
[workspace]
resolver = "2"
members = [
  "supplier-registry",
  "invoice-registry",
  "payment-policy",
  "settlement",
  "oracle-adapter",
  "treasury-adapter",
  "po-range-verifier",
  "common",
]

[workspace.package]
version  = "0.1.0"
edition  = "2021"
license  = "Apache-2.0"

[workspace.dependencies]
soroban-sdk   = "=30.0.0"
sep-40-oracle = "1.3.0"

[profile.release]
opt-level        = "z"
overflow-checks  = true
debug            = 0
strip            = "symbols"
debug-assertions = false
panic            = "abort"
codegen-units    = 1
lto              = true
```

`overflow-checks = true` in release is deliberate: this is money code and a silent
`i128` wrap is worse than a panic.

### A1.2 `contracts/rust-toolchain.toml`

```toml
[toolchain]
channel    = "1.91.0"
targets    = ["wasm32v1-none"]
components = ["rustfmt", "clippy"]
```

### A1.3 Scaffold the crates

```bash
cd contracts
for c in supplier-registry invoice-registry payment-policy settlement \
         oracle-adapter treasury-adapter po-range-verifier common; do
  mkdir -p "$c/src"
done
```

Each contract crate's `Cargo.toml` (substitute the name):

```toml
[package]
name    = "payeeproof-supplier-registry"
version.workspace = true
edition.workspace = true
license.workspace = true

[lib]
crate-type = ["lib", "cdylib"]
doctest    = false

[dependencies]
soroban-sdk = { workspace = true }
payeeproof-common = { path = "../common" }

[dev-dependencies]
soroban-sdk = { workspace = true, features = ["testutils"] }
```

`common` is a plain lib — **no `cdylib`**:

```toml
[package]
name    = "payeeproof-common"
version.workspace = true
edition.workspace = true

[lib]
doctest = false

[dependencies]
soroban-sdk = { workspace = true }
```

### A1.4 Placeholder `lib.rs` in every crate

```rust
#![no_std]
```

**Exit check A1:**
```bash
cd contracts && cargo build --target wasm32v1-none --release
```
Exits 0. `target/wasm32v1-none/release/` contains `.wasm` files.
→ **Gate A1 cleared. Tell the team in the channel.**

---

## Phase A2 — Address book + error codes crate

### A2.1 `contracts/deployments/testnet.json`

Copy the full block from `00-CONTRACT.md` §5 verbatim, including every
`TODO_PHASE_Axx` placeholder. **Commit it now.** Backend B imports this file on its
first commit; placeholders are fine, a missing file is not.

### A2.2 `contracts/deployments/txs.md`

```markdown
# PAYEEPROOF — testnet transaction log

Every demo-relevant transaction, newest first. Copy hashes here as you go;
the README's verification section is built from this file.

| When (UTC) | What | Tx hash | Explorer |
|---|---|---|---|
```

### A2.3 `common/src/errors.rs`

This is the single source of truth for §12 of the shared contract. Every contract
imports it, so one code means one thing everywhere.

```rust
use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotInitialized        = 1,
    AlreadyInitialized    = 2,
    Unauthorized          = 3,
    SupplierNotFound      = 4,
    SupplierExists        = 5,
    SupplierSuspended     = 6,
    InvalidNonce          = 7,
    NoPendingChange       = 8,
    InvoiceNotFound       = 9,
    InvoiceExists         = 10,
    InvoiceAlreadySettled = 11,
    BeneficiaryMismatch   = 12,
    AmountOverPolicy      = 13,
    CurrencyNotAllowed    = 14,
    VerdictExpired        = 15,
    VerdictStale          = 16,
    VerdictNotFound       = 17,
    CooldownActive        = 18,
    ProofInvalid          = 19,
    OracleStale           = 20,
    DestinationCommitMismatch = 21,
    PolicyNotFound        = 22,
}
```

### A2.4 `common/src/types.rs`

```rust
use soroban_sdk::{contracttype, Address, BytesN, Symbol, Vec};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum SupplierStatus {
    Pending,
    Active,
    Suspended,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Supplier {
    pub supplier_id:        BytesN<32>,
    pub mldsa_public_key:   BytesN<1952>,
    pub payout_destination: Address,
    pub metadata_hash:      BytesN<32>,
    pub status:             SupplierStatus,
    pub nonce:              u64,
    /// ledger timestamp of the last approved destination change (0 if never)
    pub last_change_at:     u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PendingChange {
    pub new_destination: Address,
    pub nonce:           u64,
    pub requested_at:    u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvoiceRecord {
    pub invoice_hash: BytesN<32>,
    pub supplier_id:  BytesN<32>,
    pub amount_minor: i128,
    pub currency:     Symbol,
    pub beneficiary:  Address,
    pub due_date:     u64,
    pub doc_sha256:   BytesN<32>,
    pub settled:      bool,
    pub settled_tx:   Option<BytesN<32>>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Policy {
    pub supplier_id:        BytesN<32>,
    pub max_amount_minor:   i128,
    pub allowed_currencies: Vec<Symbol>,
    pub cooldown_secs:      u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Verdict {
    pub verdict_id:    BytesN<32>,
    pub invoice_hash:  BytesN<32>,
    pub supplier_id:   BytesN<32>,
    pub policy_hash:   BytesN<32>,
    pub intent_hash:   BytesN<32>,
    pub registry_hash: BytesN<32>,
    pub context_hash:  BytesN<32>,
    pub allowed:       bool,
    pub reason:        Symbol,
    pub expiry:        u64,
}
```

### A2.5 `common/src/hashing.rs`

Every hash in the system is built here so Rust and TypeScript can be proven equal.

```rust
use soroban_sdk::{Address, Bytes, BytesN, Env, Symbol, xdr::ToXdr};

pub const SEP: u8 = 0x1F;

/// sha256 over a Bytes buffer, returned as BytesN<32>.
pub fn h(env: &Env, b: &Bytes) -> BytesN<32> {
    env.crypto().sha256(b).to_bytes()
}

pub fn be_i128(env: &Env, v: i128) -> Bytes {
    Bytes::from_array(env, &v.to_be_bytes())
}

pub fn be_u64(env: &Env, v: u64) -> Bytes {
    Bytes::from_array(env, &v.to_be_bytes())
}

pub fn be_u32(env: &Env, v: u32) -> Bytes {
    Bytes::from_array(env, &v.to_be_bytes())
}

pub fn sep(env: &Env) -> Bytes {
    Bytes::from_array(env, &[SEP])
}

/// Canonical 32-byte commitment to an Address.
///
/// NOTE (A5.2): this is the one place where Rust↔TS parity is NOT obvious.
/// `ToXdr for Address` serialises the address to its XDR form; the TypeScript
/// equivalent is `Address.fromString(a).toScVal().toXDR()`. Phase A5 proves these
/// agree empirically BEFORE anything depends on it. If they disagree, use the
/// fallback in A5.3 — do not guess.
pub fn address_commit(env: &Env, a: &Address) -> BytesN<32> {
    let xdr = a.clone().to_xdr(env);
    h(env, &xdr)
}

/// invoice_hash per 00-CONTRACT §8.2
pub fn invoice_hash(
    env: &Env,
    supplier_id: &BytesN<32>,
    invoice_number: &Bytes,
    amount_minor: i128,
    currency: &Symbol,
    beneficiary: &Address,
    due_date: u64,
) -> BytesN<32> {
    let mut buf = Bytes::new(env);
    buf.append(&Bytes::from(supplier_id.clone()));
    buf.append(invoice_number);
    buf.append(&sep(env));
    buf.append(&be_i128(env, amount_minor));
    buf.append(&currency.to_xdr(env));
    buf.append(&sep(env));
    buf.append(&Bytes::from(address_commit(env, beneficiary)));
    buf.append(&be_u64(env, due_date));
    h(env, &buf)
}
```

> **Why `address_commit` instead of raw strkey bytes.** Inside a contract there is
> no clean, version-stable way to get the raw 32-byte ed25519/contract payload out
> of an `Address`. Hashing the XDR form is stable, works for both `G...` and
> `C...`, and is reproducible off-chain. The cost is one extra parity assertion,
> which A5 pays once.

### A2.6 `common/src/lib.rs`

```rust
#![no_std]

pub mod errors;
pub mod hashing;
pub mod types;

pub use errors::Error;
```

**Exit check A2:**
```bash
cd contracts && cargo build -p payeeproof-common --release
cat deployments/testnet.json | python3 -m json.tool > /dev/null && echo "json ok"
```
Both pass, and `deployments/testnet.json` is committed and pushed.
→ **Gate A2 cleared. Message Backend B: "address book is on main, import it."**

---

## Phase A3 — TypeScript client stubs (unblocks Backend B)

Backend B cannot wait for your contracts to exist. Give it typed stubs now.

### A3.1 `packages/contract-clients/package.json`

```json
{
  "name": "@payeeproof/contract-clients",
  "version": "0.1.0",
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "bindings": "bash scripts/generate-bindings.sh",
    "typecheck": "tsc --noEmit -p tsconfig.json"
  },
  "dependencies": {
    "@stellar/stellar-sdk": "^17.4.0"
  },
  "devDependencies": {
    "typescript": "^5.6.0"
  }
}
```

### A3.2 `packages/contract-clients/src/addresses.ts`

```ts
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
```

### A3.3 `packages/contract-clients/src/types.ts`

Hand-write the TS mirror of `common/src/types.rs`. These become the real generated
types in A3.5 but Backend B needs them **today**.

```ts
export type SupplierStatus = 'Pending' | 'Active' | 'Suspended';

export interface Supplier {
  supplierId: string;          // hex, 64 chars
  mldsaPublicKey: string;      // base64url, 1952 bytes decoded
  payoutDestination: string;   // G... or C...
  metadataHash: string;        // hex
  status: SupplierStatus;
  nonce: bigint;
  lastChangeAt: bigint;
}

export interface PendingChange {
  newDestination: string;
  nonce: bigint;
  requestedAt: bigint;
}

export interface InvoiceRecord {
  invoiceHash: string;
  supplierId: string;
  amountMinor: bigint;
  currency: string;
  beneficiary: string;
  dueDate: bigint;
  docSha256: string;
  settled: boolean;
  settledTx: string | null;
}

export interface Verdict {
  verdictId: string;
  invoiceHash: string;
  supplierId: string;
  policyHash: string;
  intentHash: string;
  registryHash: string;
  contextHash: string;
  allowed: boolean;
  reason: string;
  expiry: bigint;
}

export const CONTRACT_ERRORS: Record<number, string> = {
  1: 'NOT_INITIALIZED', 2: 'ALREADY_INITIALIZED', 3: 'UNAUTHORIZED',
  4: 'SUPPLIER_NOT_FOUND', 5: 'SUPPLIER_EXISTS', 6: 'SUPPLIER_SUSPENDED',
  7: 'INVALID_NONCE', 8: 'NO_PENDING_CHANGE', 9: 'INVOICE_NOT_FOUND',
  10: 'INVOICE_EXISTS', 11: 'INVOICE_ALREADY_SETTLED', 12: 'BENEFICIARY_MISMATCH',
  13: 'AMOUNT_OVER_POLICY', 14: 'CURRENCY_NOT_ALLOWED', 15: 'VERDICT_EXPIRED',
  16: 'VERDICT_STALE', 17: 'VERDICT_NOT_FOUND', 18: 'COOLDOWN_ACTIVE',
  19: 'PROOF_INVALID', 20: 'ORACLE_STALE', 21: 'DESTINATION_COMMIT_MISMATCH',
  22: 'POLICY_NOT_FOUND',
};

/** Pull a contract error code out of a thrown RPC/host error. */
export function decodeContractError(e: unknown): string | null {
  const s = typeof e === 'string' ? e : (e as Error)?.message ?? '';
  const m = s.match(/Error\(Contract,\s*#(\d+)\)/);
  return m ? CONTRACT_ERRORS[Number(m[1])] ?? `UNKNOWN_${m[1]}` : null;
}
```

### A3.4 `packages/contract-clients/scripts/generate-bindings.sh`

Run this after each deploy to replace the hand-written stubs with real bindings.

```bash
#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."

NETWORK=testnet
OUT=packages/contract-clients/src/generated
mkdir -p "$OUT"

jq -r '.ours | to_entries[] | select(.value | startswith("TODO_") | not) | "\(.key) \(.value)"' \
  contracts/deployments/testnet.json |
while read -r name id; do
  echo "→ bindings for $name ($id)"
  stellar contract bindings typescript \
    --network "$NETWORK" \
    --contract-id "$id" \
    --output-dir "$OUT/$name" \
    --overwrite
done
echo "done. re-export the new modules from src/index.ts"
```

### A3.5 `packages/contract-clients/src/index.ts`

```ts
export * from './addresses.js';
export * from './types.js';
// generated bindings are re-exported here as each contract deploys:
// export * as supplierRegistry from './generated/supplier_registry/index.js';
```

**Exit check A3:**
```bash
pnpm -F @payeeproof/contract-clients typecheck
```
Passes. Backend B can `import { requireContract, decodeContractError } from '@payeeproof/contract-clients'`.
→ **Gate A3 cleared.**

---

## Phase A4 — `supplier_registry`: storage, register, reads

### A4.1 Storage keys

`supplier-registry/src/storage.rs`:

```rust
use soroban_sdk::{contracttype, BytesN};

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    /// Address of the admin allowed to register and suspend.
    Admin,
    /// supplier_id -> Supplier
    Supplier(BytesN<32>),
    /// supplier_id -> PendingChange
    Pending(BytesN<32>),
}

// Persistent-entry TTL management. 30 days of ledgers at ~5s close time.
pub const DAY_LEDGERS: u32 = 17_280;
pub const BUMP_THRESHOLD: u32 = DAY_LEDGERS * 7;
pub const BUMP_AMOUNT: u32 = DAY_LEDGERS * 30;
```

> **TTL matters even in a hackathon.** A persistent entry whose TTL lapses is
> archived and your `get_supplier` starts failing mid-demo. Bump on every read and
> write. The pattern below is copy-paste for every contract.

### A4.2 The contract

`supplier-registry/src/lib.rs`:

```rust
#![no_std]

mod storage;
#[cfg(test)]
mod test;

use payeeproof_common::{
    hashing::{address_commit, be_u64, h},
    types::{PendingChange, Supplier, SupplierStatus},
    Error,
};
use soroban_sdk::{
    contract, contractimpl, symbol_short, Address, Bytes, BytesN, Env, Symbol,
};
use storage::{DataKey, BUMP_AMOUNT, BUMP_THRESHOLD};

const TOPIC: Symbol = symbol_short!("peeproof");

#[contract]
pub struct SupplierRegistry;

#[contractimpl]
impl SupplierRegistry {
    pub fn __constructor(env: Env, admin: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
    }

    // ───────────────────────── writes ─────────────────────────

    pub fn register_supplier(
        env: Env,
        admin: Address,
        supplier_id: BytesN<32>,
        mldsa_public_key: BytesN<1952>,
        payout_destination: Address,
        metadata_hash: BytesN<32>,
    ) -> Result<(), Error> {
        admin.require_auth();
        Self::assert_admin(&env, &admin)?;

        let key = DataKey::Supplier(supplier_id.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::SupplierExists);
        }

        let supplier = Supplier {
            supplier_id: supplier_id.clone(),
            mldsa_public_key,
            payout_destination: payout_destination.clone(),
            metadata_hash,
            status: SupplierStatus::Active,
            nonce: 0,
            last_change_at: 0,
        };

        env.storage().persistent().set(&key, &supplier);
        env.storage()
            .persistent()
            .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);

        env.events().publish(
            (TOPIC, symbol_short!("sup_reg")),
            (supplier_id, payout_destination),
        );
        Ok(())
    }

    pub fn suspend_supplier(
        env: Env,
        admin: Address,
        supplier_id: BytesN<32>,
    ) -> Result<(), Error> {
        admin.require_auth();
        Self::assert_admin(&env, &admin)?;

        let mut s = Self::load(&env, &supplier_id)?;
        s.status = SupplierStatus::Suspended;
        Self::store(&env, &s);

        env.events()
            .publish((TOPIC, symbol_short!("sup_susp")), supplier_id);
        Ok(())
    }

    // ───────────────────────── reads ─────────────────────────

    pub fn get_supplier(env: Env, supplier_id: BytesN<32>) -> Result<Supplier, Error> {
        Self::load(&env, &supplier_id)
    }

    pub fn get_destination(env: Env, supplier_id: BytesN<32>) -> Result<Address, Error> {
        Ok(Self::load(&env, &supplier_id)?.payout_destination)
    }

    pub fn get_pending_change(env: Env, supplier_id: BytesN<32>) -> Option<PendingChange> {
        env.storage()
            .persistent()
            .get(&DataKey::Pending(supplier_id))
    }

    pub fn get_nonce(env: Env, supplier_id: BytesN<32>) -> u64 {
        Self::load(&env, &supplier_id).map(|s| s.nonce).unwrap_or(0)
    }

    /// Hash of the exact registry state a decision was made against.
    /// settlement re-computes this and refuses if it moved. See 00-CONTRACT §7.
    pub fn registry_hash(env: Env, supplier_id: BytesN<32>) -> Result<BytesN<32>, Error> {
        let s = Self::load(&env, &supplier_id)?;
        let mut buf = Bytes::new(&env);
        buf.append(&Bytes::from(s.supplier_id.clone()));
        buf.append(&Bytes::from(address_commit(&env, &s.payout_destination)));
        buf.append(&be_u64(&env, s.nonce));
        buf.append(&be_u64(&env, s.last_change_at));
        buf.append(&Bytes::from_array(
            &env,
            &[match s.status {
                SupplierStatus::Pending => 0u8,
                SupplierStatus::Active => 1u8,
                SupplierStatus::Suspended => 2u8,
            }],
        ));
        Ok(h(&env, &buf))
    }

    // ───────────────────────── internals ─────────────────────────

    fn assert_admin(env: &Env, who: &Address) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        if admin != *who {
            return Err(Error::Unauthorized);
        }
        Ok(())
    }

    pub(crate) fn load(env: &Env, supplier_id: &BytesN<32>) -> Result<Supplier, Error> {
        let key = DataKey::Supplier(supplier_id.clone());
        let s: Supplier = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::SupplierNotFound)?;
        env.storage()
            .persistent()
            .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
        Ok(s)
    }

    pub(crate) fn store(env: &Env, s: &Supplier) {
        let key = DataKey::Supplier(s.supplier_id.clone());
        env.storage().persistent().set(&key, s);
        env.storage()
            .persistent()
            .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
    }
}
```

### A4.3 Tests

`supplier-registry/src/test.rs`:

```rust
use super::*;
use soroban_sdk::{testutils::Address as _, Env};

fn setup() -> (Env, Address, SupplierRegistryClient<'static>) {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let id = env.register(SupplierRegistry, (admin.clone(),));
    (env.clone(), admin, SupplierRegistryClient::new(&env, &id))
}

fn dummy_pk(env: &Env) -> BytesN<1952> {
    BytesN::from_array(env, &[7u8; 1952])
}

#[test]
fn registers_and_reads_back() {
    let (env, admin, c) = setup();
    let sid = BytesN::from_array(&env, &[1u8; 32]);
    let dest = Address::generate(&env);

    c.register_supplier(
        &admin, &sid, &dummy_pk(&env), &dest,
        &BytesN::from_array(&env, &[2u8; 32]),
    );

    assert_eq!(c.get_destination(&sid), dest);
    assert_eq!(c.get_nonce(&sid), 0);
    assert!(c.get_pending_change(&sid).is_none());
}

#[test]
#[should_panic(expected = "#5")]  // SupplierExists
fn rejects_duplicate() {
    let (env, admin, c) = setup();
    let sid = BytesN::from_array(&env, &[1u8; 32]);
    let dest = Address::generate(&env);
    let mh = BytesN::from_array(&env, &[2u8; 32]);
    c.register_supplier(&admin, &sid, &dummy_pk(&env), &dest, &mh);
    c.register_supplier(&admin, &sid, &dummy_pk(&env), &dest, &mh);
}

#[test]
fn registry_hash_changes_with_destination() {
    let (env, admin, c) = setup();
    let sid = BytesN::from_array(&env, &[1u8; 32]);
    let d1 = Address::generate(&env);
    c.register_supplier(
        &admin, &sid, &dummy_pk(&env), &d1,
        &BytesN::from_array(&env, &[2u8; 32]),
    );
    let before = c.registry_hash(&sid);
    c.suspend_supplier(&admin, &sid);
    assert_ne!(before, c.registry_hash(&sid), "status must affect registry_hash");
}
```

### A4.4 Build + deploy

```bash
cd contracts
stellar contract build
ls -la target/wasm32v1-none/release/payeeproof_supplier_registry.wasm

ADMIN=$(stellar keys address payeeproof-admin)

SUPPLIER_REGISTRY_ID=$(stellar contract deploy \
  --wasm target/wasm32v1-none/release/payeeproof_supplier_registry.wasm \
  --source payeeproof-admin \
  --network testnet \
  --alias supplier_registry \
  -- --admin "$ADMIN")

echo "supplier_registry = $SUPPLIER_REGISTRY_ID"
```

Write the ID into `deployments/testnet.json` under `ours.supplier_registry` and the
deploy tx hash into `deployments/txs.md`.

**Exit check A4:**
```bash
cargo test -p payeeproof-supplier-registry      # all green
stellar contract invoke --id "$SUPPLIER_REGISTRY_ID" --source payeeproof-admin \
  --network testnet -- get_nonce --supplier_id 0101010101010101010101010101010101010101010101010101010101010101
```
Returns `0`. Contract ID committed.
→ **Gate A4 cleared. Message Backend B: "supplier_registry live at C…, run the bindings script."**

---

## Phase A5 — ML-DSA-65 destination change + parity ⭐

**This is the phase the whole submission rests on.** Take your time; everything
downstream assumes it is correct.

### A5.1 What the host function actually does

```rust
env.crypto().ml_dsa_65_verify(
    public_key: &BytesN<1952>,
    message:    &Bytes,
    signature:  &BytesN<3309>,
    context:    &Bytes,
)
```

Four facts to hold in your head:

1. It verifies a **pure, non-pre-hashed** ML-DSA.Verify under FIPS 204 for the
   given context. You pass the **raw message**, not a hash of it.
2. The **context is a domain-separation string of at most 255 bytes**; pass empty
   bytes if the signer used none. Our context is 25 bytes.
3. It returns **unit and panics** on failure — bad signature, malformed signature,
   or context over 255 bytes. There is no `bool` to branch on.
4. Sizes are fixed by the type: pk 1,952 · sig 3,309.

Consequence (3) shapes the design: **the signature check is not a test, it is the
authorization.** A wrong signature aborts the invocation. That is correct for our
use case and it is the sentence to put in the README.

### A5.2 Prove Rust↔TS parity BEFORE writing the contract logic

`address_commit` is the one byte format I will not ask you to trust. Prove it.

`contracts/supplier-registry/src/test_parity.rs`:

```rust
use payeeproof_common::hashing::address_commit;
use soroban_sdk::{Address, Env, String as SString};

/// Prints the commitment for a fixed, well-known testnet address.
/// Compare the output with packages/mldsa/test/parity.test.ts.
#[test]
fn print_address_commit() {
    let env = Env::default();
    let a = Address::from_string(&SString::from_str(
        &env,
        "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    ));
    let c = address_commit(&env, &a);
    let mut out = [0u8; 32];
    c.copy_into_slice(&mut out);
    std::println!("RUST address_commit = {}", hex(&out));
}

fn hex(b: &[u8]) -> std::string::String {
    b.iter().map(|x| std::format!("{:02x}", x)).collect()
}
```

```bash
cargo test -p payeeproof-supplier-registry print_address_commit -- --nocapture
```

`packages/mldsa/test/parity.test.ts`:

```ts
import { Address } from '@stellar/stellar-sdk';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';

const ADDR = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

// Candidate A: ScVal XDR (what ToXdr for Address is expected to produce)
const a = Buffer.from(Address.fromString(ADDR).toScVal().toXDR());
// Candidate B: ScAddress XDR
const b = Buffer.from(Address.fromString(ADDR).toScAddress().toXDR());

console.log('TS candidate A (ScVal)    =', bytesToHex(sha256(a)));
console.log('TS candidate B (ScAddress)=', bytesToHex(sha256(b)));
```

```bash
pnpm -F @payeeproof/mldsa exec tsx test/parity.test.ts
```

**Decision rule — follow it exactly:**

- One of the two TS candidates matches the Rust output → **use that one**, delete
  the other, write the match into `packages/mldsa/src/commit.ts` with a comment
  recording which candidate won and the hex you verified.
- **Neither matches** → go to A5.3. Do not tweak and re-guess.

### A5.3 Fallback if parity fails

Change the ABI so the commitment is supplied and verified against the stored one,
rather than derived from an `Address` inside the contract:

- Store `dest_commit: BytesN<32>` next to `payout_destination: Address` in
  `Supplier`.
- `register_supplier` takes an extra `dest_commit: BytesN<32>` argument, computed
  off-chain by Backend B from `StrKey.decodeEd25519PublicKey(dest)` (32 raw bytes).
- `request_destination_change` takes `new_dest_commit: BytesN<32>` and signs over
  **that**; `approve_destination_change` stores both.
- `settlement` compares `dest_commit` values instead of `Address` values, plus an
  `Address` equality check as a belt-and-braces second comparison.

This is equally secure — the commitment is still what the supplier signed — and it
removes all XDR-parity risk. **It costs 20 minutes. Take it rather than fighting
`to_xdr`.** Tell Backend B immediately if you switch, because the ABI changes.

### A5.4 The contract functions

Append to `supplier-registry/src/lib.rs`:

```rust
/// Domain separation string. 25 bytes, well under the 255-byte cap.
const DEST_CHANGE_CONTEXT: &[u8] = b"PAYEEPROOF-DEST-CHANGE-V1";
const NETWORK_ID_TESTNET: u32 = 2;

#[contractimpl]
impl SupplierRegistry {
    /// Supplier-initiated destination change.
    ///
    /// The ML-DSA-65 signature IS the authorization: a bad signature panics and
    /// aborts the whole invocation. No `require_auth` here on purpose — the
    /// supplier has no Stellar account in our model, only a post-quantum key.
    pub fn request_destination_change(
        env: Env,
        supplier_id: BytesN<32>,
        new_destination: Address,
        nonce: u64,
        signature: BytesN<3309>,
    ) -> Result<(), Error> {
        let s = Self::load(&env, &supplier_id)?;

        if s.status == SupplierStatus::Suspended {
            return Err(Error::SupplierSuspended);
        }
        // Strictly increasing nonce — replay protection.
        if nonce != s.nonce + 1 {
            return Err(Error::InvalidNonce);
        }

        let message = Self::dest_change_message(&env, &supplier_id, &new_destination, nonce);
        let context = Bytes::from_slice(&env, DEST_CHANGE_CONTEXT);

        // PANICS on an invalid signature. That is the gate.
        env.crypto()
            .ml_dsa_65_verify(&s.mldsa_public_key, &message, &signature, &context);

        let pending = PendingChange {
            new_destination: new_destination.clone(),
            nonce,
            requested_at: env.ledger().timestamp(),
        };
        let key = DataKey::Pending(supplier_id.clone());
        env.storage().persistent().set(&key, &pending);
        env.storage()
            .persistent()
            .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);

        env.events().publish(
            (TOPIC, symbol_short!("dst_req")),
            (supplier_id, new_destination, nonce),
        );
        Ok(())
    }

    /// Buyer-side second factor. Passkey-backed smart account authorises.
    pub fn approve_destination_change(
        env: Env,
        approver: Address,
        supplier_id: BytesN<32>,
    ) -> Result<Address, Error> {
        approver.require_auth();
        Self::assert_admin(&env, &approver)?;

        let key = DataKey::Pending(supplier_id.clone());
        let pending: PendingChange = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NoPendingChange)?;

        let mut s = Self::load(&env, &supplier_id)?;
        if pending.nonce != s.nonce + 1 {
            return Err(Error::InvalidNonce);
        }

        let old = s.payout_destination.clone();
        s.payout_destination = pending.new_destination.clone();
        s.nonce = pending.nonce;
        s.last_change_at = env.ledger().timestamp();
        Self::store(&env, &s);

        env.storage().persistent().remove(&key);

        env.events().publish(
            (TOPIC, symbol_short!("dst_ok")),
            (supplier_id, old, pending.new_destination.clone()),
        );
        Ok(pending.new_destination)
    }

    /// Exposed so Backend B can build the exact bytes to sign without
    /// reimplementing the format. 00-CONTRACT §8.3.
    pub fn dest_change_message(
        env: &Env,
        supplier_id: &BytesN<32>,
        new_destination: &Address,
        nonce: u64,
    ) -> Bytes {
        let mut buf = Bytes::new(env);
        buf.append(&Bytes::from_slice(env, b"PAYEEPROOF"));
        buf.append(&Bytes::from_array(env, &[0x01u8]));
        buf.append(&Bytes::from(supplier_id.clone()));
        buf.append(&Bytes::from(address_commit(env, new_destination)));
        buf.append(&be_u64(env, nonce));
        buf.append(&be_u32(env, NETWORK_ID_TESTNET));
        buf
    }
}
```

> Note the message uses `address_commit` (32 bytes), not the raw strkey, so the
> total is 10 + 1 + 32 + 32 + 8 + 4 = **87 bytes**, matching 00-CONTRACT §8.3.
> Update §8.3's TS reference to call `addressCommit()` rather than `strkeyBytes()`
> once A5.2 settles which candidate wins, and tell Backend B.

### A5.5 Rust round-trip test with a real signature

`supplier-registry/Cargo.toml` dev-dependencies:

```toml
[dev-dependencies]
soroban-sdk = { workspace = true, features = ["testutils"] }
ml-dsa      = "0.1.2"
rand        = "0.8"
```

```rust
#[cfg(test)]
mod mldsa_test {
    use super::*;
    use ml_dsa::{MlDsa65, KeyGen, signature::Signer};
    use soroban_sdk::{testutils::Address as _, Env};

    #[test]
    fn accepts_a_real_signature_and_rejects_a_tampered_one() {
        let env = Env::default();
        env.mock_all_auths();

        let mut rng = rand::thread_rng();
        let kp = MlDsa65::key_gen(&mut rng);
        let vk_bytes = kp.verifying_key().encode();
        assert_eq!(vk_bytes.len(), 1952);

        let admin = Address::generate(&env);
        let cid = env.register(SupplierRegistry, (admin.clone(),));
        let c = SupplierRegistryClient::new(&env, &cid);

        let sid = BytesN::from_array(&env, &[9u8; 32]);
        let d0 = Address::generate(&env);
        let d1 = Address::generate(&env);

        let mut pk = [0u8; 1952];
        pk.copy_from_slice(&vk_bytes);
        c.register_supplier(
            &admin, &sid,
            &BytesN::from_array(&env, &pk),
            &d0,
            &BytesN::from_array(&env, &[0u8; 32]),
        );

        // Build the exact message the contract will rebuild.
        let msg = SupplierRegistry::dest_change_message(&env, &sid, &d1, 1);
        let mut msg_bytes = std::vec![0u8; msg.len() as usize];
        msg.copy_into_slice(&mut msg_bytes);

        // Sign WITH the same context the contract passes.
        let sig = kp
            .signing_key()
            .sign_with_context(&msg_bytes, DEST_CHANGE_CONTEXT)
            .encode();
        assert_eq!(sig.len(), 3309);
        let mut sig_arr = [0u8; 3309];
        sig_arr.copy_from_slice(&sig);

        c.request_destination_change(&sid, &d1, &1, &BytesN::from_array(&env, &sig_arr));
        assert_eq!(c.get_pending_change(&sid).unwrap().new_destination, d1);

        c.approve_destination_change(&admin, &sid);
        assert_eq!(c.get_destination(&sid), d1);
        assert_eq!(c.get_nonce(&sid), 1);
    }

    #[test]
    #[should_panic]
    fn rejects_a_signature_for_a_different_destination() {
        // Same setup, but sign for d1 and submit for d2 → host function panics.
        // (Fill in from the test above; the assertion is the panic itself.)
    }
}
```

> **If `sign_with_context` is not the exact method name in `ml-dsa` 0.1.2**, check
> the crate docs for the context-accepting signer API and adjust. The requirement
> is non-negotiable: **the signature must be produced over the same context the
> contract passes**, or on-chain verification panics. This is the single most
> likely place to lose an hour.

### A5.6 TypeScript signer

`packages/mldsa/src/sign.ts` — Backend B imports this, it does not write its own:

```ts
import { Signer, verify, generateKeypair } from 'mldsa65-wasm';

export const DEST_CHANGE_CONTEXT = new TextEncoder().encode(
  'PAYEEPROOF-DEST-CHANGE-V1',
);

export function newSupplierKeypair(): { seed: string; verifyingKey: Uint8Array } {
  const { seed, verifyingKey } = generateKeypair();
  return { seed, verifyingKey };
}

/** Sign the 87-byte destination-change message with the required context. */
export function signDestChange(seed: string, message: Uint8Array): Uint8Array {
  const signer = new Signer(seed);
  try {
    return signer.sign(message, DEST_CHANGE_CONTEXT);
  } finally {
    signer.free();
  }
}

export function verifyDestChange(
  verifyingKey: Uint8Array,
  message: Uint8Array,
  signature: Uint8Array,
): boolean {
  return verify(verifyingKey, message, signature, DEST_CHANGE_CONTEXT);
}
```

> `mldsa65-wasm` is chosen over `@noble/post-quantum` specifically because it
> exposes the **context** parameter (`signer.sign(message, context)`), and its
> sizes match ours exactly: 32-byte seed, 1,952-byte verifying key, 3,309-byte
> signature. Signing is deterministic and the seed is zeroized when the signer is
> freed — hence the `try/finally`. Confirm the exact `verify` arity against the
> installed version; if `verify` does not take a context, verify through the chain
> instead and keep the local check as a size/format sanity check only.

### A5.7 End-to-end on testnet

```bash
# Backend B drives this, but you prove it works first:
stellar contract invoke --id "$SUPPLIER_REGISTRY_ID" \
  --source payeeproof-admin --network testnet \
  -- request_destination_change \
     --supplier_id <hex32> \
     --new_destination "$(stellar keys address payeeproof-attacker)" \
     --nonce 1 \
     --signature <hex3309>
```

**Exit check A5:**
```bash
cargo test -p payeeproof-supplier-registry        # including the ML-DSA tests
pnpm -F @payeeproof/mldsa test                    # parity green
```
Plus **one real testnet transaction hash** for a successful
`request_destination_change`, recorded in `deployments/txs.md`.
→ **Gate A5 cleared. This is the innovation score. Post the tx hash in the channel.**

---

## Phase A6 — `invoice_registry` ⟂

Independent of A5. If A5 is fighting you, do this while you think.

### A6.1 `invoice-registry/src/lib.rs`

```rust
#![no_std]

#[cfg(test)]
mod test;

use payeeproof_common::{types::InvoiceRecord, Error};
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, Address, BytesN, Env, Symbol,
};

const TOPIC: Symbol = symbol_short!("peeproof");
const DAY_LEDGERS: u32 = 17_280;
const BUMP_THRESHOLD: u32 = DAY_LEDGERS * 7;
const BUMP_AMOUNT: u32 = DAY_LEDGERS * 30;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    /// invoice_hash -> InvoiceRecord
    Invoice(BytesN<32>),
    /// address allowed to call mark_settled (the settlement contract)
    Settler,
}

#[contract]
pub struct InvoiceRegistry;

#[contractimpl]
impl InvoiceRegistry {
    pub fn __constructor(env: Env, admin: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
    }

    /// Called once after the settlement contract is deployed (phase A8).
    pub fn set_settler(env: Env, admin: Address, settler: Address) -> Result<(), Error> {
        admin.require_auth();
        let stored: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        if stored != admin {
            return Err(Error::Unauthorized);
        }
        env.storage().instance().set(&DataKey::Settler, &settler);
        Ok(())
    }

    pub fn submit_invoice(
        env: Env,
        submitter: Address,
        invoice_hash: BytesN<32>,
        supplier_id: BytesN<32>,
        amount_minor: i128,
        currency: Symbol,
        beneficiary: Address,
        due_date: u64,
        doc_sha256: BytesN<32>,
    ) -> Result<(), Error> {
        submitter.require_auth();

        if amount_minor <= 0 {
            return Err(Error::AmountOverPolicy);
        }

        let key = DataKey::Invoice(invoice_hash.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::InvoiceExists);
        }

        let rec = InvoiceRecord {
            invoice_hash: invoice_hash.clone(),
            supplier_id: supplier_id.clone(),
            amount_minor,
            currency,
            beneficiary,
            due_date,
            doc_sha256,
            settled: false,
            settled_tx: None,
        };

        env.storage().persistent().set(&key, &rec);
        env.storage()
            .persistent()
            .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);

        env.events().publish(
            (TOPIC, symbol_short!("inv_new")),
            (invoice_hash, supplier_id, amount_minor),
        );
        Ok(())
    }

    pub fn mark_settled(
        env: Env,
        caller: Address,
        invoice_hash: BytesN<32>,
        tx_ref: BytesN<32>,
    ) -> Result<(), Error> {
        caller.require_auth();
        let settler: Address = env
            .storage()
            .instance()
            .get(&DataKey::Settler)
            .ok_or(Error::NotInitialized)?;
        if settler != caller {
            return Err(Error::Unauthorized);
        }

        let key = DataKey::Invoice(invoice_hash.clone());
        let mut rec: InvoiceRecord = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::InvoiceNotFound)?;

        if rec.settled {
            return Err(Error::InvoiceAlreadySettled);
        }

        rec.settled = true;
        rec.settled_tx = Some(tx_ref);
        env.storage().persistent().set(&key, &rec);
        env.storage()
            .persistent()
            .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
        Ok(())
    }

    pub fn get_invoice(env: Env, invoice_hash: BytesN<32>) -> Result<InvoiceRecord, Error> {
        let key = DataKey::Invoice(invoice_hash);
        let rec: InvoiceRecord = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::InvoiceNotFound)?;
        env.storage()
            .persistent()
            .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
        Ok(rec)
    }

    pub fn exists(env: Env, invoice_hash: BytesN<32>) -> bool {
        env.storage()
            .persistent()
            .has(&DataKey::Invoice(invoice_hash))
    }
}
```

### A6.2 Why duplicate detection is free

`invoice_hash` includes supplier, number, amount, currency, beneficiary and due
date (00-CONTRACT §8.2). So `submit_invoice` returning `InvoiceExists` **is**
duplicate-invoice detection — the `DUPLICATE_INVOICE` fraud finding in Backend B's
engine is simply "the chain already has this hash". And because the beneficiary is
inside the hash, the tampered copy of a real invoice gets a *different* hash, so
both versions can coexist on-chain and be compared. That is deliberate: the demo
needs to show the two side by side.

### A6.3 Deploy

```bash
ADMIN=$(stellar keys address payeeproof-admin)
INVOICE_REGISTRY_ID=$(stellar contract deploy \
  --wasm target/wasm32v1-none/release/payeeproof_invoice_registry.wasm \
  --source payeeproof-admin --network testnet --alias invoice_registry \
  -- --admin "$ADMIN")
echo "invoice_registry = $INVOICE_REGISTRY_ID"
```

**Exit check A6:**
```bash
cargo test -p payeeproof-invoice-registry
stellar contract invoke --id "$INVOICE_REGISTRY_ID" --source payeeproof-admin \
  --network testnet -- exists --invoice_hash 00$(printf '0%.0s' {1..61})
```
Returns `false`. One real `submit_invoice` tx hash in `txs.md`.
→ **Gate A6 cleared.**

---

## Phase A7 — `payment_policy` + Verdict binding

### A7.1 The contract

`payment-policy/src/lib.rs`:

```rust
#![no_std]

#[cfg(test)]
mod test;

use payeeproof_common::{
    hashing::{address_commit, be_i128, be_u64, h},
    types::{Policy, Verdict},
    Error,
};
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, Address, Bytes, BytesN, Env, Symbol, Vec,
    xdr::ToXdr,
};

const TOPIC: Symbol = symbol_short!("peeproof");
const DAY_LEDGERS: u32 = 17_280;
const BUMP_THRESHOLD: u32 = DAY_LEDGERS * 7;
const BUMP_AMOUNT: u32 = DAY_LEDGERS * 30;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    Registry,
    Policy(BytesN<32>),
    Verdict(BytesN<32>),
}

#[contractimpl]
impl PaymentPolicy {
    pub fn __constructor(env: Env, admin: Address, registry: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Registry, &registry);
    }

    pub fn set_policy(
        env: Env,
        admin: Address,
        supplier_id: BytesN<32>,
        max_amount_minor: i128,
        allowed_currencies: Vec<Symbol>,
        cooldown_secs: u64,
    ) -> Result<BytesN<32>, Error> {
        admin.require_auth();
        Self::assert_admin(&env, &admin)?;

        let p = Policy {
            supplier_id: supplier_id.clone(),
            max_amount_minor,
            allowed_currencies,
            cooldown_secs,
        };
        let key = DataKey::Policy(supplier_id.clone());
        env.storage().persistent().set(&key, &p);
        env.storage()
            .persistent()
            .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);

        Ok(Self::hash_policy(&env, &p))
    }

    /// Evaluate an invoice against the supplier's policy and the LIVE registry,
    /// then store a verdict that binds exactly what was checked.
    pub fn evaluate(
        env: Env,
        invoice_hash: BytesN<32>,
        supplier_id: BytesN<32>,
        beneficiary: Address,
        amount_minor: i128,
        currency: Symbol,
        ttl_secs: u64,
    ) -> Result<Verdict, Error> {
        let policy: Policy = env
            .storage()
            .persistent()
            .get(&DataKey::Policy(supplier_id.clone()))
            .ok_or(Error::PolicyNotFound)?;

        let registry: Address = env
            .storage()
            .instance()
            .get(&DataKey::Registry)
            .ok_or(Error::NotInitialized)?;

        // Cross-contract reads into supplier_registry.
        let reg = registry_client::Client::new(&env, &registry);
        let destination = reg.get_destination(&supplier_id);
        let registry_hash = reg.registry_hash(&supplier_id);
        let supplier = reg.get_supplier(&supplier_id);

        // ── the actual decision ──
        let mut allowed = true;
        let mut reason = symbol_short!("ok");

        if supplier.status == payeeproof_common::types::SupplierStatus::Suspended {
            allowed = false;
            reason = symbol_short!("susp");
        } else if destination != beneficiary {
            allowed = false;
            reason = symbol_short!("benemis");
        } else if amount_minor > policy.max_amount_minor {
            allowed = false;
            reason = symbol_short!("overamt");
        } else if !policy.allowed_currencies.contains(&currency) {
            allowed = false;
            reason = symbol_short!("badcur");
        } else if supplier.last_change_at != 0
            && env.ledger().timestamp() < supplier.last_change_at + policy.cooldown_secs
        {
            allowed = false;
            reason = symbol_short!("cooldwn");
        }

        // ── bind the decision ──
        let policy_hash = Self::hash_policy(&env, &policy);
        let intent_hash = Self::hash_intent(
            &env, &invoice_hash, &beneficiary, amount_minor, &currency,
        );
        let context_hash = Self::hash_context(&env);
        let expiry = env.ledger().timestamp() + ttl_secs;

        let mut vb = Bytes::new(&env);
        vb.append(&Bytes::from(policy_hash.clone()));
        vb.append(&Bytes::from(intent_hash.clone()));
        vb.append(&Bytes::from(registry_hash.clone()));
        vb.append(&Bytes::from(context_hash.clone()));
        vb.append(&be_u64(&env, expiry));
        let verdict_id = h(&env, &vb);

        let verdict = Verdict {
            verdict_id: verdict_id.clone(),
            invoice_hash: invoice_hash.clone(),
            supplier_id,
            policy_hash,
            intent_hash,
            registry_hash,
            context_hash,
            allowed,
            reason,
            expiry,
        };

        let key = DataKey::Verdict(verdict_id.clone());
        env.storage().persistent().set(&key, &verdict);
        env.storage()
            .persistent()
            .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);

        env.events().publish(
            (TOPIC, symbol_short!("verdict")),
            (verdict_id, invoice_hash, allowed),
        );
        Ok(verdict)
    }

    pub fn get_verdict(env: Env, verdict_id: BytesN<32>) -> Result<Verdict, Error> {
        let key = DataKey::Verdict(verdict_id);
        let v: Verdict = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::VerdictNotFound)?;
        env.storage()
            .persistent()
            .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
        Ok(v)
    }

    pub fn policy_hash(env: Env, supplier_id: BytesN<32>) -> Result<BytesN<32>, Error> {
        let p: Policy = env
            .storage()
            .persistent()
            .get(&DataKey::Policy(supplier_id))
            .ok_or(Error::PolicyNotFound)?;
        Ok(Self::hash_policy(&env, &p))
    }

    // ── internals ──

    fn hash_policy(env: &Env, p: &Policy) -> BytesN<32> {
        let mut b = Bytes::new(env);
        b.append(&Bytes::from(p.supplier_id.clone()));
        b.append(&be_i128(env, p.max_amount_minor));
        b.append(&p.allowed_currencies.clone().to_xdr(env));
        b.append(&be_u64(env, p.cooldown_secs));
        h(env, &b)
    }

    fn hash_intent(
        env: &Env,
        invoice_hash: &BytesN<32>,
        beneficiary: &Address,
        amount_minor: i128,
        currency: &Symbol,
    ) -> BytesN<32> {
        let mut b = Bytes::new(env);
        b.append(&Bytes::from(invoice_hash.clone()));
        b.append(&Bytes::from(address_commit(env, beneficiary)));
        b.append(&be_i128(env, amount_minor));
        b.append(&currency.to_xdr(env));
        h(env, &b)
    }

    fn hash_context(env: &Env) -> BytesN<32> {
        let mut b = Bytes::new(env);
        b.append(&Bytes::from_array(env, &env.ledger().sequence().to_be_bytes()));
        b.append(&be_u64(env, env.ledger().timestamp()));
        h(env, &b)
    }

    fn assert_admin(env: &Env, who: &Address) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        if admin != *who { return Err(Error::Unauthorized); }
        Ok(())
    }
}

#[contract]
pub struct PaymentPolicy;

/// Cross-contract client for supplier_registry. Keep the signatures in lockstep
/// with 00-CONTRACT §9.1 — a mismatch here fails at runtime, not compile time.
mod registry_client {
    use payeeproof_common::types::Supplier;
    use soroban_sdk::{contractclient, Address, BytesN, Env};

    #[contractclient(name = "Client")]
    pub trait SupplierRegistryTrait {
        fn get_destination(env: Env, supplier_id: BytesN<32>) -> Address;
        fn registry_hash(env: Env, supplier_id: BytesN<32>) -> BytesN<32>;
        fn get_supplier(env: Env, supplier_id: BytesN<32>) -> Supplier;
    }
}
```

> **The cross-contract trait is a known trap.** `#[contractclient]` generates a
> client from a *trait you write by hand*; if your trait's return type differs from
> what the deployed contract actually returns, you get a confusing host error at
> invoke time. The deployed `supplier_registry` returns `Result<Address, Error>`,
> which on the wire is just `Address` on success — so the trait declares `Address`.
> If you change `supplier_registry`'s signature, change this trait in the same
> commit.

### A7.2 Deploy and seed a policy

```bash
PAYMENT_POLICY_ID=$(stellar contract deploy \
  --wasm target/wasm32v1-none/release/payeeproof_payment_policy.wasm \
  --source payeeproof-admin --network testnet --alias payment_policy \
  -- --admin "$ADMIN" --registry "$SUPPLIER_REGISTRY_ID")

# 10,000 USDC ceiling (7 decimals ⇒ 100_000_000_000 minor units), 1-hour cooldown
stellar contract invoke --id "$PAYMENT_POLICY_ID" \
  --source payeeproof-admin --network testnet \
  -- set_policy \
     --admin "$ADMIN" \
     --supplier_id <hex32> \
     --max_amount_minor 100000000000 \
     --allowed_currencies '["USDC"]' \
     --cooldown_secs 3600
```

> **Decimals discipline.** Stellar assets carry **7 decimals**. $5,000.00 USDC is
> `50_000_000_000` minor units, not `500_000`. Backend B's extraction pipeline
> multiplies by 10^7 exactly once; if you see amounts off by 100×, someone applied
> a 2-decimal assumption from the invoice PDF. Write a unit test for `$5,000.00 →
> 50000000000` on both sides.

**Exit check A7:**
```bash
cargo test -p payeeproof-payment-policy
```
Plus a testnet `evaluate` returning `allowed=true` for a matching beneficiary and
`allowed=false, reason=benemis` for the attacker address. Both verdict ids recorded.
→ **Gate A7 cleared.**

---

## Phase A8 — `settlement` + the TOCTOU guard ⭐

**This is the demo.** Everything above exists so that this contract can say no.

### A8.1 `settlement/src/lib.rs`

```rust
#![no_std]

#[cfg(test)]
mod test;

use payeeproof_common::{types::Verdict, Error};
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, token, Address, BytesN, Env, Symbol,
};

const TOPIC: Symbol = symbol_short!("peeproof");

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    Registry,
    Policy,
    Invoices,
}

#[contract]
pub struct Settlement;

#[contractimpl]
impl Settlement {
    pub fn __constructor(
        env: Env,
        admin: Address,
        registry: Address,
        policy: Address,
        invoices: Address,
    ) {
        let s = env.storage().instance();
        s.set(&DataKey::Admin, &admin);
        s.set(&DataKey::Registry, &registry);
        s.set(&DataKey::Policy, &policy);
        s.set(&DataKey::Invoices, &invoices);
    }

    /// Pay an invoice. Refuses on ANY of:
    ///   - verdict not found / not allowed / expired
    ///   - verdict's intent does not match the invoice on file
    ///   - registry state changed since the verdict was issued  ← the TOCTOU guard
    ///   - the invoice's beneficiary is not the supplier's current destination
    ///   - the invoice is already settled
    pub fn execute_payment(
        env: Env,
        payer: Address,
        invoice_hash: BytesN<32>,
        verdict_id: BytesN<32>,
        token_addr: Address,
    ) -> Result<i128, Error> {
        payer.require_auth();

        let registry: Address = Self::cfg(&env, DataKey::Registry)?;
        let policy: Address = Self::cfg(&env, DataKey::Policy)?;
        let invoices: Address = Self::cfg(&env, DataKey::Invoices)?;

        let pol = policy_client::Client::new(&env, &policy);
        let reg = registry_client::Client::new(&env, &registry);
        let inv = invoice_client::Client::new(&env, &invoices);

        // 1. the verdict must exist and must have said yes
        let verdict: Verdict = pol.get_verdict(&verdict_id);
        if !verdict.allowed {
            Self::block(&env, &invoice_hash, verdict.reason);
            return Err(Error::BeneficiaryMismatch);
        }

        // 2. it must not have expired
        if env.ledger().timestamp() > verdict.expiry {
            Self::block(&env, &invoice_hash, symbol_short!("expired"));
            return Err(Error::VerdictExpired);
        }

        // 3. it must be about THIS invoice
        if verdict.invoice_hash != invoice_hash {
            return Err(Error::VerdictNotFound);
        }

        // 4. ── THE TOCTOU GUARD ──
        //    Re-read the registry NOW. If the supplier's record moved at all
        //    since the verdict was computed, the verdict is stale: refuse.
        let live_registry_hash = reg.registry_hash(&verdict.supplier_id);
        if live_registry_hash != verdict.registry_hash {
            Self::block(&env, &invoice_hash, symbol_short!("stale"));
            return Err(Error::VerdictStale);
        }

        // 5. belt and braces: compare the invoice's beneficiary to the live
        //    destination directly, not only through the verdict
        let record = inv.get_invoice(&invoice_hash);
        if record.settled {
            return Err(Error::InvoiceAlreadySettled);
        }
        let live_destination = reg.get_destination(&verdict.supplier_id);
        if record.beneficiary != live_destination {
            Self::block(&env, &invoice_hash, symbol_short!("benemis"));
            return Err(Error::BeneficiaryMismatch);
        }

        // 6. move the money
        let client = token::Client::new(&env, &token_addr);
        client.transfer(&payer, &live_destination, &record.amount_minor);

        // 7. close the invoice
        inv.mark_settled(
            &env.current_contract_address(),
            &invoice_hash,
            &verdict_id,
        );

        env.events().publish(
            (TOPIC, symbol_short!("settled")),
            (invoice_hash, record.amount_minor, token_addr),
        );
        Ok(record.amount_minor)
    }

    /// Same guards, but the transfer goes through the confidential token so the
    /// amount is hidden on-chain. Phase A13 wires the token address.
    pub fn execute_confidential_payment(
        env: Env,
        payer: Address,
        invoice_hash: BytesN<32>,
        verdict_id: BytesN<32>,
        confidential_token: Address,
    ) -> Result<(), Error> {
        payer.require_auth();
        // Guards 1-5 are identical; factor them into `fn guard(...)` and call it
        // from both entry points rather than duplicating. The confidential
        // transfer itself is submitted by Backend B with its proof — this
        // function records intent and enforces policy, it does not prove.
        let _ = (invoice_hash, verdict_id, confidential_token);
        Ok(())
    }

    fn cfg(env: &Env, k: DataKey) -> Result<Address, Error> {
        env.storage().instance().get(&k).ok_or(Error::NotInitialized)
    }

    fn block(env: &Env, invoice_hash: &BytesN<32>, reason: Symbol) {
        env.events().publish(
            (TOPIC, symbol_short!("blocked")),
            (invoice_hash.clone(), reason),
        );
    }
}

mod registry_client {
    use soroban_sdk::{contractclient, Address, BytesN, Env};
    #[contractclient(name = "Client")]
    pub trait T {
        fn get_destination(env: Env, supplier_id: BytesN<32>) -> Address;
        fn registry_hash(env: Env, supplier_id: BytesN<32>) -> BytesN<32>;
    }
}

mod policy_client {
    use payeeproof_common::types::Verdict;
    use soroban_sdk::{contractclient, BytesN, Env};
    #[contractclient(name = "Client")]
    pub trait T {
        fn get_verdict(env: Env, verdict_id: BytesN<32>) -> Verdict;
    }
}

mod invoice_client {
    use payeeproof_common::types::InvoiceRecord;
    use soroban_sdk::{contractclient, Address, BytesN, Env};
    #[contractclient(name = "Client")]
    pub trait T {
        fn get_invoice(env: Env, invoice_hash: BytesN<32>) -> InvoiceRecord;
        fn mark_settled(env: Env, caller: Address, invoice_hash: BytesN<32>, tx_ref: BytesN<32>);
    }
}
```

> **An `Err` return is NOT a refund.** In Soroban, returning `Err` from a contract
> function aborts the invocation and rolls back all state — including the token
> transfer if it had already happened. So ordering matters less for safety than it
> does for *events*: the `blocked` event published before the `Err` is also rolled
> back. If you need the block to be observable on-chain, you must either (a) let
> Backend B observe the failed **simulation** (which is what the UI actually does),
> or (b) add a separate `record_block` function that succeeds. **Do (a) for the
> demo** — a failing `simulateTransaction` with `Error(Contract, #12)` is a
> perfectly good artefact and it costs no fee. Say this in the README; it is a
> design decision, not a gap.

### A8.2 The three tests that are the pitch

`settlement/src/test.rs` — write these before you deploy:

```rust
#[test]
fn pays_a_legitimate_invoice() { /* happy path, asserts balance moved */ }

#[test]
#[should_panic(expected = "#12")]   // BeneficiaryMismatch
fn refuses_a_tampered_beneficiary() {
    // register supplier with destination D_good
    // submit invoice whose beneficiary is D_attacker
    // evaluate  -> allowed = false, reason = benemis
    // execute_payment -> Error #12, and the token balance is UNCHANGED
}

#[test]
#[should_panic(expected = "#16")]   // VerdictStale
fn refuses_a_verdict_that_predates_a_destination_change() {
    // register supplier with D_good
    // submit matching invoice, evaluate -> allowed = true  (verdict V)
    // supplier legitimately changes destination to D_new (ML-DSA + approve)
    // execute_payment with verdict V -> Error #16
    // This is the TOCTOU guard. It is the most interesting test in the repo.
}
```

### A8.3 Deploy and wire

```bash
SETTLEMENT_ID=$(stellar contract deploy \
  --wasm target/wasm32v1-none/release/payeeproof_settlement.wasm \
  --source payeeproof-admin --network testnet --alias settlement \
  -- --admin "$ADMIN" \
     --registry "$SUPPLIER_REGISTRY_ID" \
     --policy "$PAYMENT_POLICY_ID" \
     --invoices "$INVOICE_REGISTRY_ID")

# invoice_registry must learn who is allowed to mark invoices settled
stellar contract invoke --id "$INVOICE_REGISTRY_ID" \
  --source payeeproof-admin --network testnet \
  -- set_settler --admin "$ADMIN" --settler "$SETTLEMENT_ID"
```

**Exit check A8:**
```bash
cargo test -p payeeproof-settlement   # all three tests green
```
Plus, on testnet, **both** of these recorded in `txs.md`:
- a successful `execute_payment` tx hash
- a failing simulation output showing `Error(Contract, #12)` for the tampered invoice

→ **Gate A8 cleared. This is CP2. Tell everyone — the product now works.**

---

## Phase A9 — Noir circuit `po_range` ⟂

The privacy claim needs one circuit of our own, not just the confidential token's
six. Keep it small: **prove the invoice amount sits inside an approved purchase-order
band without revealing the amount.**

### A9.1 Toolchain — pin exactly

```bash
curl -L https://raw.githubusercontent.com/noir-lang/noirup/main/install | bash
noirup --version 1.0.0-beta.11
nargo --version        # must print 1.0.0-beta.11

npm i -g @aztec/bb.js@0.87.0
bb --version           # must print 0.87.0
```

> **Do not float these two versions.** The confidential-token SDK pins circuits and
> verification keys to nargo `1.0.0-beta.11` and bb `0.87.0` and states the
> on-chain verifier is audited against that exact bb. Our own circuit shares the
> same verifier stack, so a different bb produces proofs the deployed verifier
> rejects. If you hit "proof verification failed" with a correct circuit, check
> `bb --version` first, every time.

### A9.2 The circuit

```bash
cd contracts/circuits
nargo new po_range
```

`circuits/po_range/src/main.nr`:

```rust
// Prove: an invoice amount lies within an approved PO band, and that the
// committed amount matches a public commitment, without revealing the amount.
//
// private: amount, blinding
// public:  commitment, po_min, po_max
fn main(
    amount: u64,
    blinding: Field,
    commitment: pub Field,
    po_min: pub u64,
    po_max: pub u64,
) {
    // 1. range
    assert(amount >= po_min);
    assert(amount <= po_max);

    // 2. the commitment really is to this amount
    let computed = std::hash::poseidon2::Poseidon2::hash([amount as Field, blinding], 2);
    assert(computed == commitment);
}

#[test]
fn accepts_in_band() {
    let amount: u64 = 50_000_000_000;
    let blinding: Field = 12345;
    let c = std::hash::poseidon2::Poseidon2::hash([amount as Field, blinding], 2);
    main(amount, blinding, c, 10_000_000_000, 100_000_000_000);
}
```

`circuits/po_range/Nargo.toml`:

```toml
[package]
name = "po_range"
type = "bin"
authors = ["payeeproof"]
compiler_version = ">=1.0.0-beta.11"
```

### A9.3 Compile, prove, export

```bash
cd circuits/po_range
nargo test
nargo compile                  # → target/po_range.json (ACIR)

# witness
cat > Prover.toml <<'EOF'
amount = "50000000000"
blinding = "12345"
commitment = "0x..."           # from `nargo test --show-output` or a helper
po_min = "10000000000"
po_max = "100000000000"
EOF
nargo execute witness

# verification key + proof, keccak transcript to match the Soroban verifier
bb write_vk -s ultra_honk --oracle_hash keccak \
   -b target/po_range.json -o target/vk
bb prove -s ultra_honk --oracle_hash keccak \
   -b target/po_range.json -w target/witness.gz -o target
bb verify -s ultra_honk --oracle_hash keccak \
   -p target/proof -k target/vk -i target/public_inputs

ls -la target/proof target/public_inputs target/vk
```

Copy the artefacts where Backend B and the frontend can load them:

```bash
mkdir -p ../vks ../artifacts
cp target/vk ../vks/po_range.vk.bin
cp target/po_range.json ../artifacts/po_range.json
sha256sum ../vks/po_range.vk.bin ../artifacts/po_range.json > ../manifest.sha256
```

> `--oracle_hash keccak` is not optional. The Soroban UltraHonk verifier we target
> is the keccak-transcript, non-ZK flavour. A proof generated with the default
> oracle hash will not verify. Also note the verifier accepts the **non-zero-
> knowledge** form of UltraHonk, so these proofs hide the witness only in the sense
> that the witness is not transmitted — do **not** claim stronger privacy than that
> in the README.

**Exit check A9:**
`bb verify` prints success locally. `../vks/po_range.vk.bin` and
`../artifacts/po_range.json` are committed with their sha256s.
→ **Gate A9 cleared.**

---

## Phase A10 — `po_range_verifier` on testnet

### A10.1 Wrap the Nethermind verifier

```toml
# po-range-verifier/Cargo.toml
[dependencies]
soroban-sdk = { workspace = true }
payeeproof-common = { path = "../common" }
ultrahonk_soroban_verifier = "0.1.0"
```

```rust
#![no_std]

use payeeproof_common::Error;
use soroban_sdk::{contract, contractimpl, contracttype, Address, Bytes, Env};

#[contracttype]
#[derive(Clone)]
pub enum DataKey { Admin, Vk }

#[contract]
pub struct PoRangeVerifier;

#[contractimpl]
impl PoRangeVerifier {
    /// VK is set at deploy time, exactly as the upstream verifier wrapper expects.
    pub fn __constructor(env: Env, admin: Address, vk: Bytes) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Vk, &vk);
    }

    pub fn verify_proof(
        env: Env,
        proof: Bytes,
        public_inputs: Bytes,
    ) -> Result<(), Error> {
        let vk: Bytes = env
            .storage()
            .instance()
            .get(&DataKey::Vk)
            .ok_or(Error::NotInitialized)?;

        // Consult the installed crate's exact entry point and signature — it is
        // `ultrahonk_soroban_verifier 0.1.0`, keccak transcript, non-ZK. Wire it
        // here; on failure map to Error::ProofInvalid.
        ultrahonk_soroban_verifier::verify(&env, &vk, &proof, &public_inputs)
            .map_err(|_| Error::ProofInvalid)
    }

    pub fn rotate_vk(env: Env, admin: Address, vk: Bytes) -> Result<(), Error> {
        admin.require_auth();
        let stored: Address = env
            .storage().instance().get(&DataKey::Admin).ok_or(Error::NotInitialized)?;
        if stored != admin { return Err(Error::Unauthorized); }
        env.storage().instance().set(&DataKey::Vk, &vk);
        Ok(())
    }
}
```

> **Read the crate before you write against it.** `ultrahonk_soroban_verifier`
> 0.1.0 declares `soroban-sdk ^28` and its README says contracts built with it
> require Protocol 28+. We are on Protocol 30 with soroban-sdk 30, so the
> *protocol* is fine, but a `^28` dependency alongside our `=30.0.0` may produce
> two soroban-sdk versions in the tree. If cargo complains, options in order:
> (1) check for a newer verifier release that takes sdk 30; (2) vendor the verifier
> crate and bump its sdk dependency; (3) **deploy the verifier as its own contract
> built in a separate cargo workspace on sdk 28/29** and call it cross-contract from
> ours. Option 3 always works and costs 15 minutes — take it rather than fighting
> the resolver at hour 20.

### A10.2 Deploy with the VK

```bash
PO_RANGE_VERIFIER_ID=$(stellar contract deploy \
  --wasm target/wasm32v1-none/release/payeeproof_po_range_verifier.wasm \
  --source payeeproof-admin --network testnet --alias po_range_verifier \
  -- --admin "$ADMIN" --vk-file-path circuits/vks/po_range.vk.bin)
```

### A10.3 Verify a real proof on testnet

```bash
cd circuits/po_range
xxd -p -c 999999 target/proof          | tr -d '\n' > /tmp/proof.hex
xxd -p -c 999999 target/public_inputs  | tr -d '\n' > /tmp/pi.hex

stellar contract invoke --id "$PO_RANGE_VERIFIER_ID" \
  --source payeeproof-admin --network testnet \
  -- verify_proof \
     --proof "$(cat /tmp/proof.hex)" \
     --public_inputs "$(cat /tmp/pi.hex)"
```

Expect success. Then flip one byte of the proof and confirm it fails — that
negative result is worth a line in the README.

> **Budget check.** UltraHonk verification costs roughly 35M CPU instructions
> against a 600M per-transaction limit on testnet, so this fits with room to spare.
> If a transaction nonetheless exceeds the declared instruction count, raise it with
> `--instruction-leeway` on the CLI rather than assuming the network limit is the
> problem — the enforced limit is what *your transaction declared*, taken from
> simulation, not the network ceiling.

**Exit check A10:** one passing and one failing `verify_proof` tx, both in `txs.md`.
→ **Gate A10 cleared.**

---

## Phase A11 — `oracle_adapter` (SEP-40) ⟂

### A11.1 Close the Reflector address gap first — 60 seconds

Open `https://reflector.network`, go to the **Oracles** tab, select **Testnet**,
and copy the contract address for the dataset you need (we want
*Foreign Exchange Rates* for the EUR invoice demo, and *Crypto* if you also want
XLM/USD). Paste both into `deployments/testnet.json` under
`external.reflector_oracle` and `external.reflector_fx`.

If reflector.network is unreachable or the testnet dataset is missing, **deploy the
mock instead and move on** — the adapter interface is identical either way, which
is the entire point of coding to SEP-40.

### A11.2 The adapter

```rust
#![no_std]

use payeeproof_common::Error;
use sep_40_oracle::{Asset, PriceFeedClient};
use soroban_sdk::{contract, contractimpl, contracttype, Address, Env, Symbol};

#[contracttype]
#[derive(Clone)]
pub enum DataKey { Admin, Feed, MaxStaleSecs }

#[contract]
pub struct OracleAdapter;

#[contractimpl]
impl OracleAdapter {
    pub fn __constructor(env: Env, admin: Address, feed: Address, max_stale_secs: u64) {
        let s = env.storage().instance();
        s.set(&DataKey::Admin, &admin);
        s.set(&DataKey::Feed, &feed);
        s.set(&DataKey::MaxStaleSecs, &max_stale_secs);
    }

    /// Price of `asset` in the feed's base asset, with a staleness guard.
    pub fn price_of(env: Env, asset: Symbol) -> Result<(i128, u32, u64), Error> {
        let feed: Address = env
            .storage().instance().get(&DataKey::Feed).ok_or(Error::NotInitialized)?;
        let max_stale: u64 = env
            .storage().instance().get(&DataKey::MaxStaleSecs).unwrap_or(900);

        let client = PriceFeedClient::new(&env, &feed);
        let decimals = client.decimals();
        let pd = client.lastprice(&Asset::Other(asset)).ok_or(Error::OracleStale)?;

        if env.ledger().timestamp().saturating_sub(pd.timestamp) > max_stale {
            return Err(Error::OracleStale);
        }
        Ok((pd.price, decimals, pd.timestamp))
    }

    /// Convert `amount` of a foreign currency into USDC minor units.
    pub fn to_usdc_minor(env: Env, asset: Symbol, amount_minor: i128) -> Result<i128, Error> {
        let (price, decimals, _) = Self::price_of(env.clone(), asset)?;
        let scale = 10i128.pow(decimals);
        amount_minor
            .checked_mul(price)
            .and_then(|v| v.checked_div(scale))
            .ok_or(Error::OracleStale)
    }
}
```

> SEP-40 feeds expose `lastprice`, `price`, `prices`, `decimals` and `base`, and
> Blend requires at minimum `lastprice` and `decimals`. Note Blend always invokes an
> oracle with `Asset::Stellar(contract_address)`, whereas FX pairs come through
> `Asset::Other(Symbol)` — make sure you pass the right variant for the feed you
> picked, or `lastprice` silently returns `None`.

**Exit check A11:** `price_of` returns a non-zero price and a recent timestamp on
testnet, through our adapter, for at least one asset.
→ **Gate A11 cleared.**

---

## Phase A12 — `treasury_adapter` (Blend v2.1) ⟂

### A12.1 Keep it thin

Blend integration is a nice-to-have. **Do not write a vault.** Expose
supply/withdraw against the existing testnet pool and let Backend B drive amounts.

```toml
# treasury-adapter/Cargo.toml
[dependencies]
soroban-sdk = { workspace = true }
payeeproof-common = { path = "../common" }
blend-contract-sdk = "2.25.0"
```

```rust
#![no_std]

use blend_contract_sdk::pool;
use payeeproof_common::Error;
use soroban_sdk::{contract, contractimpl, contracttype, vec, Address, Env, Vec};

#[contracttype]
#[derive(Clone)]
pub enum DataKey { Admin, Pool, Asset }

#[contract]
pub struct TreasuryAdapter;

#[contractimpl]
impl TreasuryAdapter {
    pub fn __constructor(env: Env, admin: Address, pool_addr: Address, asset: Address) {
        let s = env.storage().instance();
        s.set(&DataKey::Admin, &admin);
        s.set(&DataKey::Pool, &pool_addr);
        s.set(&DataKey::Asset, &asset);
    }

    /// Supply idle treasury USDC into the Blend pool.
    pub fn supply(env: Env, from: Address, amount: i128) -> Result<(), Error> {
        from.require_auth();
        let pool_addr: Address = env
            .storage().instance().get(&DataKey::Pool).ok_or(Error::NotInitialized)?;
        let asset: Address = env
            .storage().instance().get(&DataKey::Asset).ok_or(Error::NotInitialized)?;

        let client = pool::Client::new(&env, &pool_addr);
        let requests: Vec<pool::Request> = vec![
            &env,
            pool::Request { request_type: 0, address: asset, amount }, // 0 = supply
        ];
        client.submit(&from, &from, &from, &requests);
        Ok(())
    }

    /// Pull funds back out so an invoice can be paid.
    pub fn withdraw(env: Env, to: Address, amount: i128) -> Result<(), Error> {
        to.require_auth();
        let pool_addr: Address = env
            .storage().instance().get(&DataKey::Pool).ok_or(Error::NotInitialized)?;
        let asset: Address = env
            .storage().instance().get(&DataKey::Asset).ok_or(Error::NotInitialized)?;

        let client = pool::Client::new(&env, &pool_addr);
        let requests: Vec<pool::Request> = vec![
            &env,
            pool::Request { request_type: 1, address: asset, amount }, // 1 = withdraw
        ];
        client.submit(&to, &to, &to, &requests);
        Ok(())
    }
}
```

> **`request_type` numbering is Blend's, not ours.** Confirm the supply/withdraw
> codes against the installed `blend-contract-sdk` 2.25.0 before you deploy — the
> enum is documented in the crate and in Blend's integration docs. Getting this
> wrong does not fail to compile; it performs the *wrong operation*. Verify on
> testnet with a 1 USDC supply before you touch a larger amount.
>
> Also: `blend-contract-sdk` versioning is
> `[blend-protocol-version].[stellar-protocol-version].[sdk-version]`, so 2.25.0 is
> Blend v2 contracts against a Protocol 25 Soroban SDK. If that conflicts with our
> `=30.0.0`, use the same escape hatch as A10 — call the pool through a hand-written
> `#[contractclient]` trait instead of pulling the SDK in. For a hackathon that is
> often the faster path.

### A12.2 Deploy

```bash
BLEND_POOL=$(jq -r .external.blend_testnet_pool_v2 deployments/testnet.json)
BLEND_USDC=$(jq -r .external.blend_usdc deployments/testnet.json)

TREASURY_ADAPTER_ID=$(stellar contract deploy \
  --wasm target/wasm32v1-none/release/payeeproof_treasury_adapter.wasm \
  --source payeeproof-admin --network testnet --alias treasury_adapter \
  -- --admin "$ADMIN" --pool_addr "$BLEND_POOL" --asset "$BLEND_USDC")
```

**Exit check A12:** a 1 USDC supply and a 1 USDC withdraw, both with tx hashes.
→ **Gate A12 cleared.**

---

## Phase A13 — Confidential token suite ⟂

**First thing to cut if the clock is against you.** Also the biggest "wow" after
A5. Decide at CP3: if A5–A8 are not all green, skip A13 and write it up as future
work instead.

### A13.1 Get the upstream contracts

```bash
cd /tmp
git clone https://github.com/OpenZeppelin/stellar-contracts
cd stellar-contracts
git checkout v0.8.0            # the audited release the SDK and VKs are pinned to
git rev-parse --short HEAD     # expect ddc327e
```

The confidential pieces live under `examples/confidential/`:

| Directory | What it becomes |
|---|---|
| `examples/confidential/verifier` | the UltraHonk verifier with VK registry |
| `examples/confidential/compliant-token` | the confidential token itself |
| `examples/confidential/auditor` | auditor key registry |
| `examples/confidential/allowlist-policy` | optional allowlist |
| `examples/confidential/factory` | deploys token instances |

### A13.2 Build and deploy

```bash
stellar contract build       # from the stellar-contracts root
ls target/wasm32v1-none/release/*confidential*

# 1. verifier
CONF_VERIFIER=$(stellar contract deploy \
  --wasm target/wasm32v1-none/release/confidential_verifier_example.wasm \
  --source payeeproof-admin --network testnet -- --admin "$ADMIN")

# 2. register the six circuit verification keys (packed, 1760 bytes each)
#    VKs ship with the SDK: node_modules/stellar-confidential-token-sdk/circuits/vks/*.vk.bin
for vk in register withdraw transfer set_spender spender_transfer rollover; do
  stellar contract invoke --id "$CONF_VERIFIER" \
    --source payeeproof-admin --network testnet \
    -- register_vk --circuit "$vk" \
       --vk-file-path "circuits/vks/${vk}.vk.bin"
done

# 3. auditor
CONF_AUDITOR=$(stellar contract deploy \
  --wasm target/wasm32v1-none/release/confidential_auditor_example.wasm \
  --source payeeproof-admin --network testnet -- --admin "$ADMIN")

# 4. the token, wrapping testnet USDC's SAC
USDC_SAC=$(jq -r .external.usdc_sac /path/to/payeeproof/contracts/deployments/testnet.json)
CONF_TOKEN=$(stellar contract deploy \
  --wasm target/wasm32v1-none/release/confidential_compliant_token_example.wasm \
  --source payeeproof-admin --network testnet \
  -- --admin "$ADMIN" --underlying "$USDC_SAC" \
     --verifier "$CONF_VERIFIER" --auditor "$CONF_AUDITOR")
```

> **Exact constructor arguments vary by release.** Run
> `stellar contract invoke --id <id> -- --help` after upload, or read
> `examples/confidential/*/src/lib.rs` at the v0.8.0 tag, and use what is actually
> there. Do not copy my argument names on faith — I have given you the shape, the
> repo has the truth. Record the real invocation in `deployments/confidential.md`.
>
> Also note the circuit list above: v0.8.0 ships **six Noir circuits**, and
> **deposits, merges and spender revocations do not require a proof circuit** — so
> if a circuit name in the loop above does not exist, that is expected; register the
> ones that do.

### A13.3 Honesty requirements for the README

Three things must be stated plainly or we are overclaiming:

1. **Addresses stay public.** Confidential tokens hide balances and transfer
   amounts; sender and recipient addresses remain visible, by design, for
   compliance. Our pitch is "private amounts, public counterparties" — say exactly
   that.
2. **The verifier is the non-ZK UltraHonk form.** v0.8.0's verifier accepts a
   non-zero-knowledge UltraHonk proof, so it does not guarantee witness hiding.
   Write: "amounts are hidden from the ledger; the proof system in this release is
   the non-ZK UltraHonk variant, so we do not claim witness-hiding."
3. **Unaudited glue.** The TypeScript SDK is explicitly not audited and documents
   open MUST-level gaps, including no on-chain verification-key identity check
   before submitting a proof. Testnet only, and say so.

**Exit check A13:** three contract IDs in `testnet.json`, and a `register` +
`deposit` pair of tx hashes produced by Backend B through the SDK.
→ **Gate A13 cleared.**

---

## Phase A14 — `deploy_all.sh` + demo seed

Judges run one command. This phase is what makes that true from the chain side.

### A14.1 `contracts/scripts/deploy_all.sh`

```bash
#!/usr/bin/env bash
# Idempotent testnet deploy. Re-running skips anything already in testnet.json.
set -euo pipefail
cd "$(dirname "$0")/.."

NETWORK=testnet
SRC=payeeproof-admin
ADMIN=$(stellar keys address "$SRC")
DEPLOY=deployments/testnet.json
TXLOG=deployments/txs.md

jqset() { # jqset <path> <value>
  tmp=$(mktemp)
  jq --arg v "$2" "$1 = \$v" "$DEPLOY" > "$tmp" && mv "$tmp" "$DEPLOY"
}
need() { # need <ours-key>  -> echoes id, or empty if still TODO
  v=$(jq -r ".ours.$1" "$DEPLOY")
  [[ "$v" == TODO_* || -z "$v" || "$v" == "null" ]] && echo "" || echo "$v"
}
log() { printf '| %s | %s | `%s` | https://stellar.expert/explorer/testnet/tx/%s |\n' \
          "$(date -u +%FT%TZ)" "$1" "$2" "$2" >> "$TXLOG"; }

echo "▸ building"
stellar contract build

# ── supplier_registry ──
if [[ -z "$(need supplier_registry)" ]]; then
  echo "▸ deploying supplier_registry"
  ID=$(stellar contract deploy \
    --wasm target/wasm32v1-none/release/payeeproof_supplier_registry.wasm \
    --source "$SRC" --network "$NETWORK" --alias supplier_registry \
    -- --admin "$ADMIN")
  jqset '.ours.supplier_registry' "$ID"; log "deploy supplier_registry" "$ID"
fi
REG=$(need supplier_registry)

# ── invoice_registry ──
if [[ -z "$(need invoice_registry)" ]]; then
  echo "▸ deploying invoice_registry"
  ID=$(stellar contract deploy \
    --wasm target/wasm32v1-none/release/payeeproof_invoice_registry.wasm \
    --source "$SRC" --network "$NETWORK" --alias invoice_registry \
    -- --admin "$ADMIN")
  jqset '.ours.invoice_registry' "$ID"; log "deploy invoice_registry" "$ID"
fi
INV=$(need invoice_registry)

# ── payment_policy ──
if [[ -z "$(need payment_policy)" ]]; then
  echo "▸ deploying payment_policy"
  ID=$(stellar contract deploy \
    --wasm target/wasm32v1-none/release/payeeproof_payment_policy.wasm \
    --source "$SRC" --network "$NETWORK" --alias payment_policy \
    -- --admin "$ADMIN" --registry "$REG")
  jqset '.ours.payment_policy' "$ID"; log "deploy payment_policy" "$ID"
fi
POL=$(need payment_policy)

# ── settlement ──
if [[ -z "$(need settlement)" ]]; then
  echo "▸ deploying settlement"
  ID=$(stellar contract deploy \
    --wasm target/wasm32v1-none/release/payeeproof_settlement.wasm \
    --source "$SRC" --network "$NETWORK" --alias settlement \
    -- --admin "$ADMIN" --registry "$REG" --policy "$POL" --invoices "$INV")
  jqset '.ours.settlement' "$ID"; log "deploy settlement" "$ID"
  stellar contract invoke --id "$INV" --source "$SRC" --network "$NETWORK" \
    -- set_settler --admin "$ADMIN" --settler "$ID"
fi

echo "▸ done"
jq '.ours' "$DEPLOY"
```

### A14.2 `contracts/scripts/seed.sh`

Creates the demo world: one supplier, its ML-DSA keypair, a policy, and the two
invoices (clean + tampered).

```bash
#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

SRC=payeeproof-admin
ADMIN=$(stellar keys address "$SRC")
GOOD=$(stellar keys address payeeproof-supplier)
BAD=$(stellar keys address payeeproof-attacker)
REG=$(jq -r .ours.supplier_registry deployments/testnet.json)
POL=$(jq -r .ours.payment_policy    deployments/testnet.json)

# 1. ML-DSA-65 keypair for "Northwind Components" (writes seed into .env)
node ../packages/mldsa/scripts/gen-demo-key.mjs > /tmp/nw.json
SEED=$(jq -r .seed /tmp/nw.json)
PK_HEX=$(jq -r .verifyingKeyHex /tmp/nw.json)
SID=$(node ../packages/mldsa/scripts/supplier-id.mjs "Northwind Components" "GB-1234567")

grep -q DEMO_SUPPLIER_SEED ../.env 2>/dev/null \
  || echo "DEMO_SUPPLIER_SEED=$SEED" >> ../.env
grep -q DEMO_ATTACKER_DESTINATION ../.env 2>/dev/null \
  || echo "DEMO_ATTACKER_DESTINATION=$BAD" >> ../.env

# 2. register
stellar contract invoke --id "$REG" --source "$SRC" --network testnet \
  -- register_supplier --admin "$ADMIN" --supplier_id "$SID" \
     --mldsa_public_key "$PK_HEX" --payout_destination "$GOOD" \
     --metadata_hash "$(printf '00%.0s' {1..32})"

# 3. policy: 10,000 USDC ceiling, USDC only, 1h cooldown
stellar contract invoke --id "$POL" --source "$SRC" --network testnet \
  -- set_policy --admin "$ADMIN" --supplier_id "$SID" \
     --max_amount_minor 100000000000 --allowed_currencies '["USDC"]' \
     --cooldown_secs 3600

echo "seeded: supplier_id=$SID good=$GOOD attacker=$BAD"
```

### A14.3 Root `package.json` scripts (coordinate with Backend B)

```json
{
  "scripts": {
    "chain:deploy": "bash contracts/scripts/deploy_all.sh",
    "chain:seed":   "bash contracts/scripts/seed.sh",
    "chain:build":  "cd contracts && stellar contract build",
    "chain:test":   "cd contracts && cargo test"
  }
}
```

**Exit check A14:**
```bash
rm -f /tmp/fresh.json && cp contracts/deployments/testnet.json /tmp/fresh.json
pnpm chain:deploy && pnpm chain:deploy      # second run is a no-op
pnpm chain:seed
```
Second `chain:deploy` deploys nothing. `chain:seed` is re-runnable (or fails
cleanly with `SupplierExists`, which is acceptable — document it).
→ **Gate A14 cleared.**

---

## Appendix A1 — Debugging crib sheet

| Symptom | Cause | Fix |
|---|---|---|
| `Error(Contract, #N)` | one of our codes | look up N in 00-CONTRACT §12 |
| Host panic, no code, on a verify call | ML-DSA signature/context mismatch | re-run the A5 parity test; check the signer used the same 25-byte context |
| `UnexpectedSize` on a BytesN arg | wrong pk/sig length | pk must be 1952, sig 3309 — count the bytes, do not trust the encoder |
| Contract upload rejected | CLI older than 30.0.1 | `cargo install --locked stellar-cli --version 30.0.1` |
| `cargo build` fails on sdk version | two soroban-sdk versions in the tree | see the A10 escape hatch — split the workspace |
| Reads start failing hours later | persistent entry TTL lapsed | you skipped `extend_ttl`; add it and re-seed |
| `lastprice` returns `None` | wrong `Asset` variant | `Asset::Stellar(addr)` vs `Asset::Other(symbol)` |
| Proof verifies locally, fails on-chain | wrong bb version or oracle hash | `bb --version` must be 0.87.0; `--oracle_hash keccak` |
| Tx exceeds instructions | declared value from simulation too low | `--instruction-leeway`, not a network-limit problem |
| `mark_settled` → `Unauthorized` | `set_settler` never ran | run it after deploying settlement |

## Appendix A2 — What to hand over, and to whom

**To Backend B, the moment each exists:**
- `contracts/deployments/testnet.json` with real IDs (A4, A6, A7, A8, …)
- `packages/mldsa/src/{message,sign,commit}.ts` — the only signing path (A5)
- `packages/contract-clients/src/generated/*` after each `bindings` run (A3.4)
- A message the instant any ABI in 00-CONTRACT §9 changes

**To Frontend:**
- Nothing directly. Frontend reads `GET /config` from Backend B. If Frontend is
  asking you for a contract ID, the answer is "ask Backend B to expose it in
  `/config`."

**To the README (Backend B assembles, you supply):**
- Every contract ID
- Every demo tx hash from `deployments/txs.md`
- The three honesty statements from A13.3
- The one-paragraph explanation of the TOCTOU guard from A8

---

**End of BACKEND-A-CONTRACTS.md.**
