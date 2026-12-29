# Backend B — testnet transactions

Transactions produced by Backend B's services, newest first. Backend A keeps
its own log in `contracts/deployments/txs.md`; this file exists so we never
write to theirs.

| When (UTC) | Gate | What | Tx hash |
|---|---|---|---|
| 2026-12-29 04:52 | **B4** | **TypeScript-signed ML-DSA-65 payout-address change accepted on-chain.** 87-byte message, 3,309-byte signature, nonce 1, moving Northwind to `GD6ZXMZQ…4R46`. The supplier has no Stellar account — the post-quantum signature *is* the authorization. | [`da6f8895…ff83b247`](https://stellar.expert/explorer/testnet/tx/da6f889587c6e4db745c2a418fcaf64f499ab9d2c4830927c1caf747ff83b247) |

## Verified reads (no transaction, simulated — free and instant)

| Gate | What | Result |
|---|---|---|
| B7 | `supplier_registry.get_supplier` for Northwind | `ACTIVE`, destination `GB74…4ZG5`, nonce 0 |
| B4 | `supplier_registry.get_pending_change` after the change above | `GD6ZXMZQ…4R46` at nonce 1 |
| B7 | `invoice_registry.exists` for an unknown hash | `false` |

## Screening results (gate B7 / CP2)

Run `pnpm -F @payeeproof/api demo:block` to reproduce:

| Document | Status | Invoice hash | Finding |
|---|---|---|---|
| `northwind-clean.pdf` | `VERIFIED` | `06aaba9d…` | none |
| `northwind-tampered.pdf` | `BLOCKED` | `2245be97…` | `BENEFICIARY_MISMATCH` — registry says `GB74…4ZG5`, invoice says `GB6J…ADX2` |

The two hashes differ because 00-CONTRACT §8.2 puts the beneficiary inside
`invoice_hash`, so a tampered copy is a different invoice on-chain.
