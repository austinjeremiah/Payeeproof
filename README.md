# PAYEEPROOF

> Stops invoice-fraud payments before the money moves.
> Stellar Testnet · Protocol 30 · Soroban · ML-DSA-65 post-quantum signatures

PAYEEPROOF stops invoice-fraud payments before the money moves. A supplier's
payout address is bound to a post-quantum ML-DSA-65 key verified on-chain by
Soroban's Protocol 30 host functions, so changing where a supplier gets paid
requires a signature the attacker cannot forge plus an approval signed by the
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
- **Never pays an invoice twice** — once an invoice number is paid, every other
  copy from that supplier is blocked, even one with a corrected address.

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

Requires **Node 22.12+**, **pnpm 9**, **Docker**, and Python 3.11+ to read PDFs.
Takes about three minutes on a cold clone. `pnpm demo` installs, brings up
Postgres and Redis, migrates, seeds, renders the demo invoices, and starts the
API, the worker and the web app. The committed `.env.example` carries testnet
values only.

Then open **http://localhost:3000** and press **Run demo**: seven steps that
upload a real invoice and a tampered copy, show the block, let the supplier sign
a new address, and pay. The steps up to the block work without keys.

**What works without any keys:** uploading, reading and screening invoices
against the live contracts, so you can see the fraud block. Invoices are then
read from the PDF's own text. Add an OpenAI key as `LLM_API_KEY` to have a
vision model read the page as well: that is one paid request per uploaded invoice.

**Scans and photos** have no text to read. Install
[Tesseract](https://tesseract-ocr.github.io/tessdoc/Installation.html) for them.
With only an AI key the model reads the page, but in our tests it misread the
56-character address. Its checksum gives that away, so the invoice is blocked.

**Approving and paying needs signing keys.** Ours are not in the repo. To get
your own contracts, wallets and test USDC in one go, with Rust and the
[Stellar CLI](https://developers.stellar.org/docs/tools/cli) installed:

```bash
pnpm chain:deploy -- --fresh    # your own set of contracts on testnet
pnpm chain:seed                 # wallets, test USDC, the demo supplier; fills in .env
```

> If ports 5432 or 6379 are already in use on your machine, `pnpm demo` picks
> the next free ports and writes them into `.env` for you. If 3000 is taken, the
> web app moves too: the banner at the end shows its address.

**Just want to look at the web app?** It also runs alone on sample data, with no
Docker, keys or chain: see [`frontend/README.md`](frontend/README.md).

The same story from the terminal:

```bash
pnpm -F @payeeproof/api demo:full      # the whole story, printing every tx hash
pnpm -F @payeeproof/api demo:block     # just the block, with assertions
pnpm -F @payeeproof/api smoke          # every route in the API contract
pnpm test                              # the full test suite
```

`demo:full` runs against the live testnet contracts and needs the signing keys:
upload, approve, pay, upload the tampered copy, watch it refused at both approve
and pay, move the payout address with an ML-DSA-65 signature and the buyer's
approval, then reconcile. It uses a fresh invoice number each run, so it is
repeatable — reusing one is correctly rejected as a duplicate.

### Environment variables

Documented in [`.env.example`](.env.example), committed with testnet values
only. No mainnet key, no customer data. The groups are: network and RPC URLs,
contract IDs (normally read from `backend/contracts/deployments/testnet.json`), the
three signing keys (`PLATFORM_SECRET_KEY` administers the contracts,
`BUYER_SECRET_KEY` approves and pays, `AGENT_SECRET_KEY` is the demo's AI agent),
Postgres/Redis URLs, optional LLM credentials, agent payment settings, and the
demo identities.

The signing keys are **testnet** accounts funded by friendbot. They never hold
real value. No `S...` key, no API key and no ML-DSA seed is ever read by
a frontend.

## Verify it on-chain

Every contract below is deployed and live on Stellar testnet. This set is from
29 December, when we added `reactivate_supplier`.

| Contract | Testnet ID |
|---|---|
| `supplier_registry` | `CADXQ3MZVHMXQPLH7N35UCU5KNCFI4HP2YNSC54E7LWXDT7O2FAODXYI` |
| `invoice_registry` | `CDOGKSIGGELFU4KMP65TER33ZQNKMTCONCKNQF64LMQ72I3NHZR5SMXC` |
| `payment_policy` | `CBQTY35PYDBBC4YHYWBMWLCQFRAKUN7FFSODV72TGOAQANCIKVINTOAP` |
| `settlement` | `CBAWZH7JEUXGGFTGK7USOVPK22AMTC46SGLP3GU7P2FB5DNLSGAUD3ZW` |
| `po_range_verifier` | `CB4TNS2354AK76FEIGXV5P74EDKIXHX5UMBXVTJISPKJ77A5TOHR47KO` |
| `oracle_adapter` | `CDC2SBKIXTTSN4QTVXH24RA2N6UBQLJLTO5Z3IZYKRTUMFASFO33PVVK` |
| `treasury_adapter` | `CBXYRP7VU4HLCYYPGY3QIQVV26HREAAWF622WE4SGFBG4CTQ2CH3G5AA` |
| `confidential_token` | `CAHUGEHHRPIGGUQDLKHHBQVNFMZOZ75E4MMPQAUOIDBCARSPC4YDX7JJ` |
| `confidential_verifier` | `CBZ53AO75K7VMYDLMPVUXQG7JFZ4PYY77P5DV6WEUPFTSADVZV2F4PBL` |
| `confidential_auditor` | `CDNJYGMBKG6F5Q2O36DPPQVSOY6COVLQAVI7K33ENYPL4BZMMXFDEZ5V` |
| `confidential_settlement` | `CDKLMDHRU6LW4JUP33CS2S6ARAOJSJQDGRTINLDV36UYYA2HZZTG2A7P` |

The transactions that matter, newest first. Full logs:
[`backend/contracts/deployments/txs.md`](backend/contracts/deployments/txs.md) (chain) and
[`backend/TXS.md`](backend/TXS.md) (services).

| What | Transaction |
|---|---|
| **Invoice approved by this API, `payment_policy.evaluate`** | [`af24eaa3…`](https://stellar.expert/explorer/testnet/tx/af24eaa3eacc88682996a87ef9558c6924b4aaa487c92d4bf2ef92efd7e2271b) |
| **5,000 USDC paid by this API from the buyer's wallet, `settlement.execute_payment`** | [`67bd1fff…`](https://stellar.expert/explorer/testnet/tx/67bd1fffe644f2f52bb586921a2502d47f6ad12f48b12c06afdbdbc77e68e0ae) |
| **New payout address, signed with ML-DSA-65 from TypeScript** | [`60059491…`](https://stellar.expert/explorer/testnet/tx/600594911ed17b35cb2a93759c2f0cb1377e677459ff14f61df7d047129148c0) |
| The buyer accepts that address, and only now does it count | [`47c7d2ae…`](https://stellar.expert/explorer/testnet/tx/47c7d2ae7d8d99fa686a0f72e62889038b86e2f5f2b40cf08ca6976b6f817f50) |
| Supplier suspended, then reactivated | [`df9b71ca…`](https://stellar.expert/explorer/testnet/tx/df9b71cae765975910a91f0cac7077cc44bcc29de27f7f099486a473872cc959), [`f10c9b58…`](https://stellar.expert/explorer/testnet/tx/f10c9b58b014716d2efe6310197bab7b9af7e774feb7b12a2c4151ee7e3e4017) |
| An AI agent pays 0.01 USDC for a supplier check | [`ab9c3f22…`](https://stellar.expert/explorer/testnet/tx/ab9c3f22f2415bd798a47b68fce0049304be7af873d572afc6a8696bf9f268c7) |
| Idle XLM lent to Blend through `treasury_adapter` | [`053dfc9f…`](https://stellar.expert/explorer/testnet/tx/053dfc9f524497faaf1ba9a978d27f2a66018588b69db42bc550dde3c3c35a8b) |

These are from the set before it, with the same code for these functions:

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
  alongside it. The text layer decides the *spelling* of the payout address, 56
  characters that nobody can check by eye, while the model decides *which*
  address is the payment destination. An address that fails Stellar's checksum is
  dropped, so a misread one is never paid. A disagreement between them lowers
  confidence and is recorded.
- ✅ **Fraud screening, all seven finding codes**, screened against live chain
  state.
- ✅ **The block**: a tampered invoice is refused off-chain and on-chain.
- ✅ **Stale-verdict (TOCTOU) guard**, with a recorded refusal transaction.
- ✅ **Suppliers registered, suspended and reactivated on-chain** from the API.
  Every change re-screens the supplier's unpaid invoices.
- ✅ **Treasury**: idle XLM earns interest in Blend's testnet pool. XLM, because
  that pool does not take our test USDC.
- ✅ **Reconciliation and a verifiable audit trail** — every row with a
  transaction hash links to the explorer.
- ✅ **Web app**: suppliers, invoices, approvals, treasury, agent payments,
  reconciliation and audit trail, all reading the live API and testnet.
- ⚠️ **Approving with a passkey**: the web app has the passkey wallet code, but
  the API has no routes for browser-signed transactions yet. In the demo the
  server signs with the buyer's testnet key, and the app says "demo key" wherever
  that happens.
- ⚠️ **Confidential payments**: amounts are hidden from the ledger; **sender
  and recipient addresses stay public by design**, for compliance. This
  release's verifier accepts the **non-zero-knowledge** UltraHonk form, so we
  do **not** claim witness hiding. The TypeScript SDK is unaudited. Testnet
  only. The contracts are live and the payment above is real, but the app does
  not send private payments yet and says so instead of paying in public.
- ⚠️ **Oracle**: a SEP-40 adapter. Pyth Pro is swappable behind the same
  interface but needs a subscription key we do not have.
- ⚠️ **Agent payments**: MPP charge mode is implemented and was settled on
  testnet (tx `e52cbf27…`, ledger 6,499,828). x402 is **not** implemented and
  is no longer advertised: it needs a facilitator key we do not have, and
  `@x402/*` requires `mppx >=0.17` while `@stellar/mpp` is built against
  `^0.6`, so the two cannot share a process.
- ⚠️ **CCTP**: the API looks up Circle's attestation and can mint on Stellar. The
  burn leg needs funds on a second chain, so no full transfer was made.
- ❌ **Not built**: multi-tenant auth, mainnet deployment, audited key custody.

Key custody in the demo is a demo affordance, not a design claim. The server
holds the demo supplier's ML-DSA seed and the buyer's wallet key, so the whole
flow can be watched from one place. A real supplier and a real buyer hold their
own.

## Layout

```
backend/        contracts, API, worker, prover and shared packages (backend/README.md)
frontend/       the web app, Next.js (frontend/README.md)
Docs/           00-CONTRACT.md: what the three parts agreed on
```

## Licence

Apache-2.0
