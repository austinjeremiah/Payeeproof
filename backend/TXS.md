# Backend B — testnet transactions

Transactions produced by Backend B's services, newest first. Backend A keeps
its own log in `backend/contracts/deployments/txs.md`; this file exists so we never
write to theirs.

Reproduce all of it with the API and worker running:

```bash
pnpm -F @payeeproof/api demo:full     # the whole story, prints every hash
pnpm -F @payeeproof/api demo:block    # just the fraud block, with assertions
```

## The full run

| Step | What | Tx hash |
|---|---|---|
| 2 | `payment_policy.evaluate` — verdict `7e2b9f0c…` stored on-chain | [`e004f066…`](https://stellar.expert/explorer/testnet/tx/e004f066b55d7d1ee9290916893ec968cd5270d2dbe296f94d943d6a2a27f1dd) |
| 3 | **`settlement.execute_payment` — 5,000.00 USDC settled** | [`b1fad096…`](https://stellar.expert/explorer/testnet/tx/b1fad09616e1be990cd2bf6d48f346035b912ce787ee105239dfde8d9fb154de) |
| 7 | **ML-DSA-65 signed payout change, verified on-chain** | [`f482e5b0…`](https://stellar.expert/explorer/testnet/tx/f482e5b07b8ac452c7d3bcd0df41c9be43e054297b85fdf1ecfa6bdde756beb1) |
| — | `invoice_registry.submit_invoice` | [`d66baf92…`](https://stellar.expert/explorer/testnet/tx/d66baf92d9442d79) |
| — | First TS-signed ML-DSA-65 change (gate B4) | [`da6f8895…`](https://stellar.expert/explorer/testnet/tx/da6f889587c6e4db745c2a418fcaf64f499ab9d2c4830927c1caf747ff83b247) |
| B9 | **An AI agent pays 0.01 USDC for a supplier attestation** — real MPP charge-mode SEP-41 transfer, verified and settled server-side (ledger 6,499,828) | [`e52cbf27…`](https://stellar.expert/explorer/testnet/tx/e52cbf27b399b1a7e4d1220967537b8e37560c152c5ab7f8be17b4b5fdff0641) |
| B10 | **ZK proof verified on-chain** — amount inside its purchase-order band, amount never revealed (ledger 6,499,881) | [`f3aaa2c2…`](https://stellar.expert/explorer/testnet/tx/f3aaa2c234ca1964cd8200963f61773e843500445cd658a21285c05127e4fb55) |
| B11 | **Confidential deposit** — public USDC moved into a hidden balance | [`7f81a6e5…`](https://stellar.expert/explorer/testnet/tx/7f81a6e53c18e847651307f1944d47c331b869bfc6344d9fae5ae161beb3d2ca) |
| B11 | **Merge** — folds the deposit into the spendable balance (skip it and the balance exists but cannot be spent) | [`a7e622f3…`](https://stellar.expert/explorer/testnet/tx/a7e622f3621d2bba4ec2e23865455b4b221b444242afa4c5ab7d249cd8e655a0) |
| — | Earlier approval + settlement pair | [`c0cd2a24…`](https://stellar.expert/explorer/testnet/tx/c0cd2a24d35f7d929bbac27f248ef99707c0a67ac286df0da2ccdd768cb90a71) · [`acc48e9e…`](https://stellar.expert/explorer/testnet/tx/acc48e9ec9f1a9cf81525ae4621428931da8204563e9a892d3c1ef2213c42327) |

## What gets refused, and how

| Attempt | Result |
|---|---|
| Approve the tampered invoice | `BENEFICIARY_MISMATCH` — expected `GB74…4ZG5`, observed `GB6J…ADX2` |
| Pay the tampered invoice | `VERDICT_NOT_FOUND` — it never got an approval to spend |
| Re-submit an invoice already on-chain | `DUPLICATE_INVOICE` (BLOCK) — the registry already holds that hash |

No fee is spent on a refusal: `settlement.execute_payment` is simulated before
submission, and a failing simulation carrying `Error(Contract, #N)` is the
observable artefact of the block, because an `Err` return rolls back its own
events.

## Verified reads (simulated — free and instant)

| What | Result |
|---|---|
| `supplier_registry.get_supplier` for Northwind | `ACTIVE`, destination `GB74…4ZG5` |
| `supplier_registry.get_pending_change` after a signed change | `GD6ZXMZQ…4R46` at nonce 1 |
| `invoice_registry.exists` for an unknown hash | `false` |

## Screening (gate B7 / CP2)

| Document | Status | Invoice hash | Finding |
|---|---|---|---|
| clean | `VERIFIED` | `06aaba9d…` | none |
| tampered | `BLOCKED` | `2245be97…` | `BENEFICIARY_MISMATCH` |

The hashes differ because 00-CONTRACT §8.2 puts the beneficiary inside
`invoice_hash`, so a tampered copy is a different invoice on-chain rather than
a collision.
