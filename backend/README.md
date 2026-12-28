# PAYEEPROOF contracts

Soroban contracts (Rust, Protocol 30) that decide whether an invoice may be paid.
Testnet only. Live addresses are in
[`testnet.json`](../contracts/deployments/testnet.json) and every recorded
transaction is in [`txs.md`](../contracts/deployments/txs.md).

| Contract | What it does | Status |
|---|---|---|
| `supplier-registry` | Holds each supplier's payout address. Changing it needs the supplier's ML-DSA-65 signature and the buyer's approval | Live |
| `invoice-registry` | One record per invoice, keyed by a hash of its contents, so duplicates are rejected | Live |
| `payment-policy` | Checks a recorded invoice against the live supplier record and stores a verdict | Live |
| `settlement` | Pays an approved invoice, after checking again that nothing changed | Live |
| `po-range-verifier` | Checks a zero-knowledge proof that an invoice fits its purchase order, without showing the amount | Live |
| `oracle-adapter` | Converts other currencies to USDC with Reflector's live prices | Live |
| `treasury-adapter` | Lends idle money to the Blend pool to earn interest, and takes it back | Live |
| `confidential-settlement` | Pays a supplier with the amount hidden, through OpenZeppelin's confidential token. [What it hides and what it doesn't](../contracts/deployments/confidential.md) | Live |

## Demo settings

- **The cooldown is 0 for the demo supplier.** The policy can refuse payments for
  a set time after a payout address changes. The rule is in the contract and
  covered by tests, but the demo changes an address and pays it minutes later, so
  it is switched off there. A real deployment should set `cooldown_secs` in
  `set_policy`, for example to 86400 (24 hours).

- **Payments use our own test USDC**, not Circle's. It is a normal Stellar asset with
  no value. Circle's faucet gives too little for the demo invoice. Switching is one
  `set_token` call: see [the steps](../Docs/BACKEND-A-CHANGES.md#3-usdc-ours-now-circles-at-the-end).

## Deploy your own copy

```sh
pnpm install
pnpm chain:deploy --fresh   # new contracts, controlled by your own wallets
pnpm chain:seed             # wallets, test USDC and the demo supplier
```

It takes about 5 minutes and needs the Stellar CLI, `jq` and Rust. Wallets are
created and funded for you, on testnet only. Without `--fresh`, `chain:deploy`
uses the contracts that are already live.

## Build and test

Needs the Rust version pinned in `contracts/rust-toolchain.toml` and Stellar CLI 30.

```sh
cd backend/contracts
stellar contract build
cargo test --workspace

cd po-range-verifier   # built on its own, because its library needs an older Soroban SDK
stellar contract build
cargo test
```
