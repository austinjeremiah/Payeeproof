# PAYEEPROOF

> Stops invoice-fraud payments before the money moves.
> Stellar Testnet · Protocol 30 · Soroban · ML-DSA-65 post-quantum signatures

PAYEEPROOF stops invoice-fraud payments before the money moves. A supplier's
payout address is bound to a post-quantum ML-DSA-65 key verified on-chain by
Soroban's Protocol 30 host functions, so changing where a supplier gets paid
requires a signature the attacker cannot forge plus a passkey approval from the
buyer. An AI pipeline extracts invoice fields; the on-chain policy engine
refuses to settle to any address the supplier never authorised — and refuses
again if the supplier's details changed after approval. Built for finance and
accounts-payable teams at companies that pay suppliers in stablecoins.

## What it does

- **Reads an invoice PDF** — PyMuPDF text layer first, Tesseract OCR only when
  there is no text layer. An LLM extracts fields; a deterministic regex
  backstop owns the one field that matters, the 56-character Stellar payout
  address, and wins on conflict.
- **Screens it against the live chain** — seven fraud checks, every one of them
  comparing the document against what `supplier_registry` says *right now*, not
  a cached copy.
- **Refuses to pay the wrong address** — the tampered copy of a real invoice is
  blocked off-chain by the screening engine and on-chain by `payment_policy`
  and `settlement`, which re-read the registry and reject a stale verdict.

## Who it's for

Finance and accounts-payable teams at companies paying suppliers in
stablecoins. Business email compromise and invoice fraud are the named problem:
the attacker does not break your systems, they change one field on a real
invoice and wait for someone to pay it. PAYEEPROOF makes the payout address
something only the supplier's post-quantum key can move.

## How to run

```bash
git clone <repo> && cd payeeproof
pnpm demo
```

Requires **Node 22.12+**, **pnpm 9**, **Docker**, and Python 3.11+ for the OCR
step. Takes about three minutes on a cold clone. `pnpm demo` installs, brings
up Postgres and Redis, migrates, seeds, renders the demo invoices, and starts
the API and the worker. Nothing else to configure — the committed
`.env.example` carries testnet values only.

> If ports 5432 or 6379 are already in use on your machine, `pnpm demo` picks
> the next free ports and writes them into `.env` for you.

Then, to watch the fraud block happen:

```bash
pnpm -F @payeeproof/api demo:full      # the whole story, printing every tx hash
pnpm -F @payeeproof/api demo:block     # just the block, with assertions
pnpm -F @payeeproof/api smoke          # every route in the API contract
pnpm test                              # the full test suite
```

`demo:full` walks all nine steps against live testnet contracts: upload,
approve, pay, upload the tampered copy, watch it refused at both approve and
pay, move the payout address with an ML-DSA-65 signature, then reconcile. It
renders a fresh invoice number each run, so it is repeatable — reusing one is
correctly rejected as a duplicate by the on-chain registry.

### Environment variables

Documented in [`.env.example`](.env.example), committed with testnet values
only. No mainnet key, no customer data. The groups are: network and RPC URLs,
contract IDs (normally read from `contracts/deployments/testnet.json`), the
platform signing key, Postgres/Redis URLs, optional LLM credentials, agent
payment settings, and the demo identities.

`PLATFORM_SECRET_KEY` is a **testnet** account funded by friendbot. It never
holds real value. No `S...` key, no API key and no ML-DSA seed is ever read by
a frontend.

## Verify it on-chain

Every contract below is deployed and live on Stellar testnet.

| Contract | Testnet ID |
|---|---|
| `supplier_registry` | `CANOP25BVDFCRGCVPN27YZEMXA4QA4FH5WQAFDS5RGPYCMATK47K54LD` |
| `invoice_registry` | `CALSLVWT3QOFYQDSEKO3Z3DJKGIEOVE6KZ764ZRWR5EAEL4XXV7ALMZR` |
| `payment_policy` | `CAGVKWP6IUF6H2VM74FCYDQDO3WFGPDTHLJKNN573J2PSWP4RMRZSB2C` |
| `settlement` | `CAQEQQRJLGVRPORBQMMHA46T4KSQAJVX5VRLERFY6K6RODEPIU5ETUKA` |
| `po_range_verifier` | `CB4TNS2354AK76FEIGXV5P74EDKIXHX5UMBXVTJISPKJ77A5TOHR47KO` |
| `oracle_adapter` | `CDC2SBKIXTTSN4QTVXH24RA2N6UBQLJLTO5Z3IZYKRTUMFASFO33PVVK` |
| `treasury_adapter` | `CBXYRP7VU4HLCYYPGY3QIQVV26HREAAWF622WE4SGFBG4CTQ2CH3G5AA` |
| `confidential_token` | `CCN36V7FXTC2UVUKULF4ZULPOXVVSWHP625E2YYZAVSXB6Q25WGRWQJ7` |
| `confidential_verifier` | `CBZ53AO75K7VMYDLMPVUXQG7JFZ4PYY77P5DV6WEUPFTSADVZV2F4PBL` |
| `confidential_auditor` | `CCEJGF4U7CLBGIBVH4YUDMVWLWWAAKHC2HHEXIFOOMNCDKIGTWATETNK` |

The transactions that matter, newest first. Full logs:
[`contracts/deployments/txs.md`](contracts/deployments/txs.md) (chain) and
[`backend-b/TXS.md`](backend-b/TXS.md) (services).

| What | Transaction |
|---|---|
| **Payout address change signed with ML-DSA-65, verified on-chain** | [`d39d4f09…`](https://stellar.expert/explorer/testnet/tx/d39d4f09fda46084844532e3fa12ac1ccc125d44756b3940654283523439c890) |
| **The same change, signed from TypeScript by this API** | [`da6f8895…`](https://stellar.expert/explorer/testnet/tx/da6f889587c6e4db745c2a418fcaf64f499ab9d2c4830927c1caf747ff83b247) |
| **Invoice approved by this API — `payment_policy.evaluate`** | [`e004f066…`](https://stellar.expert/explorer/testnet/tx/e004f066b55d7d1ee9290916893ec968cd5270d2dbe296f94d943d6a2a27f1dd) |
| **5,000.00 USDC settled by this API — `settlement.execute_payment`** | [`b1fad096…`](https://stellar.expert/explorer/testnet/tx/b1fad09616e1be990cd2bf6d48f346035b912ce787ee105239dfde8d9fb154de) |
| Buyer approves the payout address change | [`0439c448…`](https://stellar.expert/explorer/testnet/tx/0439c44892cc6a1dd415ab47592ebd3800785091099078a152a60e23343d87ea) |
| **Policy refuses the tampered invoice, `BENEFICIARY_MISMATCH`** | [`dcf9f31b…`](https://stellar.expert/explorer/testnet/tx/dcf9f31bf3c4f982e6f9d9faae916ab339b8a94656b2eae5177314e5c3d456e3) |
| Policy allows the clean $5,000 invoice | [`2579f29c…`](https://stellar.expert/explorer/testnet/tx/2579f29c06ed7cf4f872b186c52182e164ca35f4f33c4e9930837be0e7415675) |
| **Tampered invoice refused at settlement, `payment_blocked`** | [`d82ffabd…`](https://stellar.expert/explorer/testnet/tx/d82ffabd576a1194270de99aa5c456a662e224e0fa53404e0cfbfdf8b74a119f) |
| Clean invoice paid, `payment_settled` | [`0eecee57…`](https://stellar.expert/explorer/testnet/tx/0eecee57daf4cc7b14400c081d476826e0b8caf3984005e55b0f0eb91e711000) |
| Confidential payment — amount hidden on-chain | [`09e309f8…`](https://stellar.expert/explorer/testnet/tx/09e309f88469a95e686ad6398a7e57bf674d8511fe542aad8190c4f18c001849) |
| ZK verifier refuses the same proof with one byte changed | [`20a4faf3…`](https://stellar.expert/explorer/testnet/tx/20a4faf397a8fc5555c3c8154d3d3389c9e6a2ab005bfa478e1ba8e65f4ddae5) |

## How it works

```
  invoice.pdf
      │  POST /api/v1/invoices          returns immediately, extraction is async
      ▼
  ┌─────────────┐   PyMuPDF text layer, Tesseract only if there is none
  │ extraction  │   LLM fields + deterministic regex backstop
  └─────┬───────┘   regex wins on the payout address
        ▼
  ┌─────────────┐   reads supplier_registry LIVE, reconciles the local row
  │  screening  │   7 checks → VERIFIED or BLOCKED
  └─────┬───────┘
        ▼
  ┌─────────────┐   payment_policy.evaluate stores a Verdict binding the exact
  │  approval   │   registry state the decision was made against
  └─────┬───────┘
        ▼
  ┌─────────────┐   settlement re-reads the registry and refuses if anything
  │ settlement  │   moved since the verdict — the TOCTOU guard
  └─────────────┘
```

**The guard worth understanding.** A supplier record being valid at screening
time does not mean it is still valid at payment time. The verdict binds the
exact registry state the decision was made against, so settlement can refuse to
execute on a stale "safe" verdict after the supplier's payout destination
changed. That closes a time-of-check/time-of-use gap that a naive
"screen, then pay" pipeline leaves wide open.

**Why the block is visible as a failed simulation.** Returning `Err` from a
Soroban function rolls back the whole invocation, including any event it
published. So the observable artefact of an on-chain refusal is a failing
`simulateTransaction` carrying `Error(Contract, #12)`. That costs no fee, is
instant, and is exactly what the API surfaces. It is a design decision, not a
gap.

## What's finished and what isn't

- ✅ **ML-DSA-65 supplier authorization, verified on-chain.** 87-byte message,
  3,309-byte signature, 25-byte domain-separation context, signed from both
  Rust and TypeScript against shared test vectors.
- ✅ **AI invoice extraction with a vision model.** The page is rendered and
  read by an OpenAI model through Mastra, with the PDF text layer supplied
  alongside it. The text layer decides the *spelling* of the payout address —
  56 base32 characters with no checksum, where one transposed character is
  invisible and fatal — while the model decides *which* address is the payment
  destination. A disagreement between them lowers confidence and is recorded.
- ✅ **Fraud screening, all seven finding codes**, screened against live chain
  state.
- ✅ **The block**: a tampered invoice is refused off-chain and on-chain.
- ✅ **Stale-verdict (TOCTOU) guard**, with a recorded refusal transaction.
- ✅ **Reconciliation and a verifiable audit trail** — every row with a
  transaction hash links to the explorer.
- ⚠️ **Confidential payments**: amounts are hidden from the ledger; **sender
  and recipient addresses stay public by design**, for compliance. This
  release's verifier accepts the **non-zero-knowledge** UltraHonk form, so we
  do **not** claim witness hiding. The TypeScript SDK is unaudited. Testnet
  only.
- ⚠️ **Oracle**: a SEP-40 adapter. Pyth Pro is swappable behind the same
  interface but needs a subscription key we do not have.
- ⚠️ **Agent payments**: MPP charge mode is implemented and was settled on
  testnet (tx `e52cbf27…`, ledger 6,499,828). x402 is **not** implemented and
  is no longer advertised: it needs a facilitator key we do not have, and
  `@x402/*` requires `mppx >=0.17` while `@stellar/mpp` is built against
  `^0.6`, so the two cannot share a process.
- ⚠️ **CCTP**: route shapes implemented; the burn leg needs funds on a second
  chain and was not exercised.
- ❌ **Web frontend**: not built. The API is complete and documented, and every
  route returns typed fixtures with `USE_FIXTURES=true`, but there is no UI in
  this repo. Use the API and the demo scripts.
- ❌ **Not built**: multi-tenant auth, mainnet deployment, audited key custody.

Key custody in the demo is a demo affordance, not a design claim: we hold one
ML-DSA seed for the demo supplier so the signing flow is watchable. A real
supplier holds its own.

## Layout

```
contracts/      Soroban contracts and the testnet address book   (Backend A)
backend/        contract sources                                  (Backend A)
packages/       mldsa signing helpers, contract clients           (Backend A)
backend-b/      api, worker, prover, shared-types                 (Backend B)
docs/           00-CONTRACT.md — the frozen seams between the three
```

## Licence

Apache-2.0
