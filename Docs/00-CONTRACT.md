# PAYEEPROOF — 00-CONTRACT.md

**The shared contract between Backend A, Backend B and Frontend.**

Read this before you write a single line. Nothing in `BACKEND-A-CONTRACTS.md`,
`BACKEND-B-SERVICES.md` or `FRONTEND.md` may contradict this file. If you need to
change something here, change it **here first**, announce it in the team channel,
and only then change your own doc.

- Hackathon: **Stellar Hacks: Full Orbit** (DoraHacks)
- Submission deadline: **2026-12-29 20:00 UTC** (= 2026-12-30 01:30 IST)
- Network: **Stellar Testnet only** (Protocol 30 "Bell")
- Team: **Backend A** (contracts & crypto), **Backend B** (services & intelligence), **Frontend** (web app)

---

## 0. Table of contents

1. [Why this file exists](#1-why-this-file-exists)
2. [Judging rubric → what we optimise](#2-judging-rubric--what-we-optimise)
3. [Repository layout](#3-repository-layout)
4. [Version lock](#4-version-lock)
5. [Network + address book](#5-network--address-book)
6. [Environment variables](#6-environment-variables)
7. [Domain model (canonical)](#7-domain-model-canonical)
8. [Canonical byte formats](#8-canonical-byte-formats-cryptographic-truth)
9. [On-chain contract interfaces](#9-on-chain-contract-interfaces-the-abi-freeze)
10. [REST API contract](#10-rest-api-contract)
11. [WebSocket / SSE events](#11-websocket--sse-events)
12. [Error code table](#12-error-code-table)
13. [Deliverable gates](#13-deliverable-gates-strict)
14. [Integration checkpoints](#14-integration-checkpoints)
15. [Git workflow](#15-git-workflow)
16. [Demo script (the thing judges watch)](#16-demo-script-the-thing-judges-watch)
17. [Submission checklist](#17-submission-checklist)

---

## 1. Why this file exists

Three people are building one product in under 30 hours. The only way that works
is if the **seams are frozen before the work starts**. The seams are:

| Seam | Owner of truth | Consumer |
|---|---|---|
| Contract ABI (function names, arg order, types) | Backend A | Backend B |
| Deployed contract IDs | Backend A | Backend B, Frontend |
| Canonical signing bytes (ML-DSA message + context) | Backend A | Backend B |
| REST API shape | Backend B | Frontend |
| Event names + payloads | Backend B | Frontend |
| Error codes | Backend A → Backend B | Frontend |

**Rule:** a seam is frozen the moment it is written here. Backend B must be able
to write its client code against section 9 *before* Backend A has finished the
contracts. Frontend must be able to build pages against section 10 *before*
Backend B has finished the routes. Nobody waits.

To make that literally true:

- Backend A publishes `contracts/deployments/testnet.json` **with placeholder IDs
  on day one**, then fills in real IDs as each contract deploys.
- Backend B runs with `MOCK_CHAIN=true` until Backend A's gate A3 lands, which
  returns realistic fake data from the same route shapes.
- Frontend runs against `NEXT_PUBLIC_API_MOCK=true` until Backend B's gate B2
  lands, which serves MSW fixtures from the same route shapes.

---

## 2. Judging rubric → what we optimise

The event is a single ranked leaderboard scored out of 100, with no tracks and no
partner prizes:

| Criterion | Points | What it actually means for us |
|---|---|---|
| **Working product** | 30 | It builds, it runs, and it matches the README. A judge clones and runs **one command**. |
| **Innovation** | 25 | ML-DSA-65 supplier authorization is new on Stellar. Lead with it. |
| **Market fit** | 25 | Invoice fraud is a real, large, named problem. The README must name the buyer. |
| **Code quality** | 20 | Workspaces, typed clients, tests, no secrets committed, clean READMEs. |

Ties go to the higher *Working product* score. Only work done during the
hackathon is scored.

**Operational consequences, non-negotiable:**

1. `pnpm demo` must work from a cold clone on testnet. This is gate **X3**.
2. Every contract we deploy gets its **contract ID written into the root README**.
3. Every demo step produces a **transaction hash** we can paste into
   `stellar.expert/explorer/testnet/tx/<hash>`.
4. Anything unfinished is labeled unfinished in the README. Do not hide it; the
   rules explicitly allow labeled work-in-progress and judges penalise
   README/reality mismatch harder than missing features.

---

## 3. Repository layout

One pnpm workspace + one cargo workspace in a single repo.

```
payeeproof/
├── README.md                      # judge-facing. Gate X3 owner: Backend B.
├── AGENTS.md                      # "How to run" for agentic judges. Gate X3.
├── pnpm-workspace.yaml
├── package.json                   # root scripts: demo, dev, test
├── .env.example                   # every var in section 6, no values
├── docs/
│   ├── 00-CONTRACT.md             # this file
│   ├── BACKEND-A-CONTRACTS.md
│   ├── BACKEND-B-SERVICES.md
│   └── FRONTEND.md
├── backend/
│   ├── contracts/                 # ── BACKEND A ──
│   │   ├── Cargo.toml             # cargo workspace root
│   │   ├── rust-toolchain.toml
│   │   ├── supplier-registry/
│   │   ├── invoice-registry/
│   │   ├── payment-policy/
│   │   ├── settlement/
│   │   ├── oracle-adapter/
│   │   ├── treasury-adapter/
│   │   ├── circuits/              # Noir circuit (po_range)
│   │   ├── scripts/               # deploy_all.sh, seed.sh
│   │   └── deployments/
│   │       └── testnet.json       # THE address book. Backend A writes it.
│   ├── packages/
│   │   ├── contract-clients/      # TS bindings. A publishes, B consumes.
│   │   └── mldsa/                 # ML-DSA-65 signing helpers. A writes, B consumes.
│   ├── api/                       # ── BACKEND B ── Fastify
│   ├── worker/                    # BullMQ workers
│   ├── prover/                    # UltraHonk proving service
│   ├── shared-types/              # zod schemas + TS types. B publishes, FE consumes.
│   └── fixtures/                  # demo invoices
└── frontend/                      # ── FRONTEND ── Next.js
```

> **Moved on 29 December.** The repo now has two main folders. Where these docs say
> `contracts/`, `packages/`, `fixtures/` or `services/`, look in `backend/`.
> `apps/web/` is `frontend/`. Package names (`@payeeproof/...`) did not change.

**Ownership is absolute.** Backend A does not edit `services/`. Backend B does not
edit `contracts/`. Frontend does not edit either. Cross-boundary changes go
through a message and a PR review, not a direct commit.

`packages/shared-types` is the one shared-write package. Rule: **append only**
during the hackathon. Never rename an existing field; add a new one and deprecate.

---

## 4. Version lock

Verified against Stellar's own release notes and the Protocol 30 upgrade guide.
**Do not float these.** A floating version at hour 20 is how a hackathon dies.

### Rust / Soroban

| Thing | Pin | Note |
|---|---|---|
| `soroban-sdk` | `=30.0.0` | Protocol 30 ML-DSA host fns live here |
| Rust toolchain | `1.96.0` | stellar-cli 30 refuses to build with 1.91.0 |
| Build target | `wasm32v1-none` | artefacts land in `target/wasm32v1-none/release/` |
| Stellar CLI | `>=30.0.1` | required when rebuilding against the P30 SDK |
| `sep-40-oracle` | `1.3.0` | oracle trait + client + mock |
| `blend-contract-sdk` | `2.25.0` | `[blend-ver].[stellar-proto-ver].[sdk-ver]` |

`contracts/rust-toolchain.toml`:

```toml
[toolchain]
channel = "1.96.0"
targets = ["wasm32v1-none"]
components = ["rustfmt", "clippy"]
```

### JavaScript / TypeScript

| Package | Pin | Used by |
|---|---|---|
| `node` | `>=22.12.0` | Smart Account Kit requires it |
| `pnpm` | `9.x` | all |
| `@stellar/stellar-sdk` | `^17.4.0` | A, B, FE — **one copy only** |
| `smart-account-kit` | `^0.11.1` | B, FE |
| `@stellar/mpp` + `mppx` | latest | B |
| `@x402/stellar` + `@x402/core` | latest | B |
| `@blend-capital/blend-sdk` | `^2.2.0` | B |
| `stellar-confidential-token-sdk` | git dep, see below | B, FE |
| `@aztec/bb.js` | `0.87.0` **exact** | B (prover), FE (browser prover) |
| `@noir-lang/noir_js` | `1.0.0-beta.11` **exact** | B, FE |
| `nargo` | `1.0.0-beta.11` **exact** | A (circuits) |
| `mldsa65-wasm` | `^0.2.1` | B — **see the context gotcha below** |
| `next` | `15.x` | FE |
| `@stellar/stellar-wallets-kit` | `>=2.3.0` | FE |

Confidential token SDK is **not published to npm**. Install as a git dependency:

```bash
pnpm add "github:brozorec/stellar-confidential-token-sdk"
```

Its `prepare` script compiles `dist/` on install. Pin the commit in
`package.json` once it installs clean — do not let it drift.

> ### ⚠️ The bb.js version is load-bearing
> The confidential-token SDK pins `bb` / `@aztec/bb.js` to **0.87.0** and says to
> keep it exact, because the on-chain verifier is audited against it. A different
> bb.js produces proofs the deployed verifier rejects. If you see
> "proof verification failed" and the circuit is correct, check this first.

> ### ⚠️ The ML-DSA context gotcha — read this twice
> Soroban's host function verifies a **pure (non-pre-hashed) ML-DSA.Verify under
> FIPS 204, for a given context**, where context is a domain-separation string of
> at most 255 bytes.
>
> `@noble/post-quantum`'s `ml_dsa65.sign(msg, secretKey)` does **not** expose a
> context parameter. If you sign with noble and verify on-chain with a non-empty
> context, **verification fails and the contract panics** — and you will lose an
> hour to it.
>
> **Decision: we use `mldsa65-wasm` on the Node side**, which supports
> `signer.sign(message, context)`. Backend A's Rust tests use RustCrypto `ml-dsa`,
> which also supports context. We pass a non-empty context (section 8) because
> domain separation is part of the security story we are pitching.

---

## 5. Network + address book

### Network

| Key | Value |
|---|---|
| Network passphrase | `Test SDF Network ; September 2015` |
| Soroban RPC | `https://soroban-testnet.stellar.org` |
| Horizon | `https://horizon-testnet.stellar.org` |
| Friendbot | `https://friendbot.stellar.org` |
| Explorer | `https://stellar.expert/explorer/testnet` |
| Protocol | 30 ("Bell") |

Per-transaction resource limits on testnet are the same values as mainnet:
**600,000,000 instructions** and **~40 MB memory**. This matters: UltraHonk
verification costs roughly 35M CPU instructions, so it fits on testnet
comfortably. Older Noir-on-Stellar tutorials tell you to run a local
`stellar/quickstart` with `--limits unlimited`; **that advice is obsolete for our
purposes.** We deploy to public testnet.

### Third-party contract IDs (testnet) — VERIFIED

```jsonc
// contracts/deployments/testnet.json — the "external" block.
// Backend A owns this file. Everyone reads it. Nobody else writes it.
{
  "network": "testnet",
  "passphrase": "Test SDF Network ; September 2015",
  "rpc": "https://soroban-testnet.stellar.org",

  "external": {
    "usdc_sac":            "CAMDYGZI53TV4UMCHNOYEJ2345TDL4HDD5PD5Y67MW3W5FXECMZVFW7M",
    "usdc_issuer":         "GDGYBVVEL5XMBH6FDCA2NCGU4J5XG5JP35WLVIKUMBOBEMYMNQHBTIF3",
    "circle_usdc_sac":     "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    "circle_usdc_issuer":  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",

    "smart_account_wasm_hash":
      "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
    "webauthn_verifier":   "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",

    "cctp_token_messenger_minter":
      "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP",
    "cctp_message_transmitter":
      "CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY",
    "cctp_forwarder":
      "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ",
    "cctp_stellar_domain": 27,

    "blend_pool_factory_v2":
      "CDV6RX4CGPCOKGTBFS52V3LMWQGZN3LCQTXF5RVPOOCG4XVMHXQ4NTF6",
    "blend_backstop_v2":
      "CBDVWXT433PRVTUNM56C3JREF3HIZHRBA64NB2C3B2UNCKIS65ZYCLZA",
    "blend_testnet_pool_v2":
      "CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF",
    "blend_usdc":
      "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU",
    "blend_xlm":
      "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    "blend_blnd":
      "CB22KRA3YZVCNCQI64JQ5WE7UY2VAV7WFLK6A2JN3HEX56T2EDAFO7QF",

    "reflector_oracle": "TODO_PHASE_A11",
    "pyth_lazer_verifier": "UNUSED_NO_API_KEY"
  },

  "ours": {
    "supplier_registry":  "TODO_PHASE_A4",
    "invoice_registry":   "TODO_PHASE_A6",
    "payment_policy":     "TODO_PHASE_A7",
    "settlement":         "TODO_PHASE_A8",
    "po_range_verifier":  "TODO_PHASE_A10",
    "oracle_adapter":     "TODO_PHASE_A11",
    "treasury_adapter":   "TODO_PHASE_A12",
    "confidential_token": "TODO_PHASE_A13",
    "confidential_verifier": "TODO_PHASE_A13",
    "confidential_auditor":  "TODO_PHASE_A13",
    "confidential_settlement": "TODO_PHASE_A13"
  }
}
```

### Two addresses that are NOT verified — close these in phase A11

1. **Reflector testnet oracle address.** The mainnet addresses are known
   (`CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M` for Stellar assets,
   `CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN` for crypto), but the
   **testnet** addresses must be read from reflector.network's `/Oracles` tab,
   selecting Testnet, at build time. Phase A11 does this in 60 seconds. Until then,
   A11 deploys the `sep-40-oracle` mock so nothing blocks.

2. **Pyth on Stellar is out.** Integrating Pyth Pro requires subscribing to receive
   signed Lazer updates off-chain and cross-contract calling `pyth-lazer-stellar`'s
   `verify_update`, and since the Pyth Core upgrade of 31 July 2026 every Core user
   needs an API key. We have no key. **Decision:** the oracle layer is written
   against the SEP-40 `PriceFeedTrait` interface, so Reflector / RedStone / a mock
   are all drop-in. The README says "SEP-40 oracle adapter (Reflector on testnet;
   Pyth Pro swappable behind the same interface, requires a subscription key)."
   That is honest and it still scores.

### CCTP address trap — memorise this

CCTP messages store only a 32-byte payload, so `mintRecipient` is always treated as
a contract. **Both `mintRecipient` and `destinationCaller` must be the
CctpForwarder address**, converted to 32-byte hex. Setting either to a user
account (`G...`) or a muxed address (`M...`) leaves the funds stuck and
**unrecoverable**. The real recipient goes in the hook data instead.

Hook data layout: bytes 0–23 zero (reserved), bytes 24–27 the version (`0`),
bytes 28–31 the length of the recipient strkey, bytes 32+ the recipient strkey as
UTF-8, then any integrator payload.

Precision: the message `amount` is always in six-decimal units. On a Stellar
source burn the seventh decimal stays in the user's account (0.1234567 USDC burns
0.123456). On a Stellar destination mint the amount is scaled by 10.

---

## 6. Environment variables

Single `.env.example` at the repo root, committed with **no values**. Each service
reads the subset it needs. **Nothing secret is ever committed.** The submission
rules require environment variables to be documented with no secrets, so this file
is judged.

```bash
# ─── NETWORK (all services) ───────────────────────────────────────────────
STELLAR_NETWORK=testnet
STELLAR_NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
STELLAR_RPC_URL=https://soroban-testnet.stellar.org
STELLAR_HORIZON_URL=https://horizon-testnet.stellar.org
STELLAR_FRIENDBOT_URL=https://friendbot.stellar.org

# ─── CONTRACT IDS (written by contracts/deployments/testnet.json) ─────────
# Services load the JSON; these overrides exist for one-off testing only.
SUPPLIER_REGISTRY_ID=
INVOICE_REGISTRY_ID=
PAYMENT_POLICY_ID=
SETTLEMENT_ID=
PO_RANGE_VERIFIER_ID=
ORACLE_ADAPTER_ID=
TREASURY_ADAPTER_ID=
CONFIDENTIAL_TOKEN_ID=
USDC_SAC_ID=CAMDYGZI53TV4UMCHNOYEJ2345TDL4HDD5PD5Y67MW3W5FXECMZVFW7M   # our test USDC, see BACKEND-A-CHANGES.md

# ─── SMART ACCOUNTS (B + FE) ──────────────────────────────────────────────
SMART_ACCOUNT_WASM_HASH=c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1
WEBAUTHN_VERIFIER_ADDRESS=CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F

# ─── PLATFORM KEYS (B only — NEVER in the frontend) ───────────────────────
PLATFORM_SECRET_KEY=            # S... pays fees, sponsors deploys. Testnet only.
FEE_SPONSOR_SECRET_KEY=         # S... optional second key for fee bumps

# ─── DATA (B only) ────────────────────────────────────────────────────────
DATABASE_URL=postgresql://payeeproof:payeeproof@localhost:5432/payeeproof
REDIS_URL=redis://localhost:6379

# ─── AI / OCR (B only) ────────────────────────────────────────────────────
LLM_API_KEY=
LLM_MODEL=
LLM_BASE_URL=
OCR_ENGINE=tesseract            # tesseract | pymupdf-only
TESSERACT_LANG=eng

# ─── AGENT PAYMENTS (B only) ──────────────────────────────────────────────
MPP_RECIPIENT_PUBLIC_KEY=       # G... receives agent payments
MPP_PRICE_USDC=0.01
X402_FACILITATOR_URL=https://channels.openzeppelin.com/x402/testnet
X402_FACILITATOR_API_KEY=       # from https://channels.openzeppelin.com/testnet/gen

# ─── CROSS-CHAIN (B only) ─────────────────────────────────────────────────
CCTP_ATTESTATION_API=https://iris-api-sandbox.circle.com
CCTP_SOURCE_CHAIN_RPC=          # e.g. Base Sepolia, only if we run the burn leg

# ─── FRONTEND (public — assume the world reads these) ─────────────────────
NEXT_PUBLIC_API_URL=http://localhost:3001
NEXT_PUBLIC_STELLAR_RPC_URL=https://soroban-testnet.stellar.org
NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
NEXT_PUBLIC_SMART_ACCOUNT_WASM_HASH=c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1
NEXT_PUBLIC_WEBAUTHN_VERIFIER_ADDRESS=CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F
NEXT_PUBLIC_EXPLORER_BASE=https://stellar.expert/explorer/testnet
NEXT_PUBLIC_BB_WASM_PATH=/bb        # bb.js dest/browser/ served here
NEXT_PUBLIC_API_MOCK=false

# ─── DEMO ─────────────────────────────────────────────────────────────────
DEMO_SUPPLIER_SEED=             # base64 32-byte ML-DSA seed, generated by seed.sh
DEMO_NEW_DESTINATION=           # G... where the supplier moves to in the demo
DEMO_ATTACKER_DESTINATION=      # G... the fraudulent payout address
CONFIDENTIAL_AUDITOR_SECRET=    # hex, opens the hidden amounts. Keep it secret
```

**Secret handling rules:**

- `PLATFORM_SECRET_KEY` is a **testnet** key funded by friendbot. It never holds
  mainnet value. Say this in the README so nobody thinks we committed a live key.
- No `S...` key, no API key, and no ML-DSA seed is ever read by `apps/web`.
  Frontend talks to Backend B; Backend B talks to keys.
- `DEMO_SUPPLIER_SEED` is generated by `contracts/scripts/seed.sh` into `.env`,
  which is gitignored. The *seed derivation* is documented; the seed is not committed.

---

## 7. Domain model (canonical)

These names are frozen. Rust structs, Prisma models, zod schemas and React props
all use **these exact field names**.

### Supplier

| Field | Type | Notes |
|---|---|---|
| `supplier_id` | `BytesN<32>` / hex string | `sha256(legal_name ‖ tax_id)` — stable, derivable |
| `legal_name` | string | off-chain only |
| `tax_id` | string | off-chain only |
| `mldsa_public_key` | `BytesN<1952>` / base64 | ML-DSA-65 verifying key |
| `payout_destination` | `Address` / `G...`|`C...` | the **only** address we will pay |
| `status` | enum | `PENDING` \| `ACTIVE` \| `SUSPENDED` |
| `metadata_hash` | `BytesN<32>` | `sha256(canonical JSON of off-chain record)` |
| `nonce` | `u64` | monotonic, prevents replay of destination changes |

### Invoice

| Field | Type | Notes |
|---|---|---|
| `invoice_id` | uuid | off-chain primary key |
| `invoice_hash` | `BytesN<32>` | **on-chain key**. See section 8. |
| `supplier_id` | `BytesN<32>` | links to Supplier |
| `invoice_number` | string | as printed on the document |
| `amount_minor` | `i128` | **integer minor units**, 7 decimals for Stellar assets |
| `currency` | `Symbol` | `USDC` \| `EURC` \| `USD` \| `EUR` |
| `beneficiary` | `Address` | the payout address **the document asks for** |
| `due_date` | `u64` | unix seconds |
| `doc_sha256` | `BytesN<32>` | hash of the uploaded file bytes |
| `status` | enum | see state machine below |

### Invoice state machine — frozen

```
UPLOADED ──extract──> EXTRACTED ──screen──> VERIFIED ──approve──> APPROVED ──pay──> SETTLED
                           │                    │                     │
                           └──> EXTRACTION_FAILED│                    └──> SETTLEMENT_FAILED
                                                 └──> BLOCKED  (fraud finding, terminal until resolved)
```

- A `BLOCKED` invoice can move to `VERIFIED` **only** after an approved
  destination change, never by editing the invoice.
- `SETTLED` is terminal.
- Frontend renders exactly these eight states. No others. No inventing
  `PROCESSING`.

### FraudFinding

| Field | Type | Notes |
|---|---|---|
| `finding_id` | uuid | |
| `invoice_id` | uuid | |
| `code` | enum | `BENEFICIARY_MISMATCH` \| `UNREGISTERED_SUPPLIER` \| `AMOUNT_OVER_POLICY` \| `DUPLICATE_INVOICE` \| `SUPPLIER_SUSPENDED` \| `DESTINATION_RECENTLY_CHANGED` \| `CURRENCY_MISMATCH` |
| `severity` | enum | `BLOCK` \| `WARN` \| `INFO` |
| `expected` | string | what the registry says |
| `observed` | string | what the document says |
| `detail` | string | human sentence for the UI |

`BLOCK` severity ⇒ invoice goes to `BLOCKED`. `WARN` ⇒ stays `VERIFIED` but the UI
shows an amber banner and the approve button requires a typed confirmation.

### Verdict (the cryptographic binding)

| Field | Type | Notes |
|---|---|---|
| `verdict_id` | `BytesN<32>` | `sha256(policy_hash ‖ intent_hash ‖ registry_hash ‖ be_bytes_u64(ttl_secs))`. No clock values: it is a storage key, which must be the same in simulation and execution |
| `policy_hash` | `BytesN<32>` | hash of the policy set that was evaluated |
| `intent_hash` | `BytesN<32>` | hash of (invoice_hash, beneficiary, amount, currency) |
| `registry_hash` | `BytesN<32>` | hash of the supplier record as read at evaluation time |
| `context_hash` | `BytesN<32>` | ledger sequence + timestamp at evaluation |
| `expiry` | `u64` | ledger seconds; settlement refuses an expired verdict |

**Why this exists (and it is the sentence we put in the README):** a supplier
record being valid at screening time does not mean it is still valid at payment
time. The verdict binds the exact registry state the decision was made against, so
settlement can refuse to execute on a stale "safe" verdict after the supplier's
payout destination changed. That closes a time-of-check/time-of-use gap.

---

## 8. Canonical byte formats (cryptographic truth)

**Any disagreement here means signatures fail on-chain.** Backend A implements
these in Rust, Backend B implements them in TypeScript, and
`packages/mldsa/test/parity.test.ts` proves the two agree. That parity test is a
hard gate (A5/B4) — do not proceed past it.

### 8.1 `supplier_id`

```
supplier_id = sha256( utf8(lowercase(trim(legal_name))) ‖ 0x1F ‖ utf8(trim(tax_id)) )
```

`0x1F` (unit separator) prevents `("ab","c")` colliding with `("a","bc")`.

### 8.2 `invoice_hash`

```
invoice_hash = sha256(
    supplier_id                      // 32 bytes
  ‖ utf8(invoice_number)             // variable
  ‖ 0x1F
  ‖ be_bytes_i128(amount_minor)      // 16 bytes, big-endian, two's complement
  ‖ xdr(ScVal::Symbol(currency))     // xdr.ScVal.scvSymbol(currency).toXDR()
  ‖ 0x1F
  ‖ address_commit(beneficiary)      // 32 bytes, sha256(xdr(ScVal::Address(beneficiary)))
  ‖ be_bytes_u64(due_date)           // 8 bytes
)
```

`invoice_hash` deliberately **includes the beneficiary**. A tampered invoice with a
swapped payout address therefore produces a *different* `invoice_hash`, which is
itself the first fraud signal.

### 8.3 ML-DSA-65 destination-change message — the money format

Context (domain separation, 25 bytes, well under the 255-byte cap):

```
context = utf8("PAYEEPROOF-DEST-CHANGE-V1")
```

Message (signed by the supplier's ML-DSA-65 secret key, **not** pre-hashed —
the host function performs pure ML-DSA.Verify):

```
message =
    utf8("PAYEEPROOF")               // 10 bytes, literal
  ‖ 0x01                             // version byte
  ‖ supplier_id                      // 32 bytes
  ‖ address_commit(new_destination)  // 32 bytes
  ‖ be_bytes_u64(nonce)              // 8 bytes
  ‖ be_bytes_u32(network_id)         // 4 bytes, 0x00000002 = testnet
                                     // total: 87 bytes
```

`address_commit(a) = sha256(xdr(ScVal::Address(a)))`, the same commitment as in 8.2.

The one TypeScript implementation is `packages/mldsa` (`destChangeMessage`,
`signDestChange`, `addressCommit`). **Nobody reimplements this inline.** Its
`test/vectors.json` is checked by both the TypeScript and the Rust contract tests.

### 8.4 ML-DSA-65 sizes — hard-coded everywhere

| Item | Bytes | Soroban type |
|---|---|---|
| Seed (private) | 32 | never on-chain |
| Public / verifying key | 1,952 | `BytesN<1952>` |
| Signature | 3,309 | `BytesN<3309>` |
| Context | ≤ 255 | `Bytes` |

These are not guesses — they are the ML-DSA-65 parameter-set sizes the host
function's type signature enforces:

```rust
env.crypto().ml_dsa_65_verify(
    public_key: &BytesN<1952>,
    message:    &Bytes,
    signature:  &BytesN<3309>,
    context:    &Bytes,
)
```

It returns unit and **panics** if verification fails, the signature is malformed,
or the context exceeds 255 bytes. There is no boolean to check. Design around the
panic: a failing signature aborts the whole invocation, which is exactly what we
want for an authorization check, but it means **you cannot "try" a signature and
branch on the result**. If you need a soft check, do it off-chain in Backend B
first and let the contract be the hard gate.

### 8.5 Transport encoding

Bytes cross the REST boundary as **base64url without padding**, and appear in
URLs/logs as **lowercase hex**. One rule, no exceptions:

| Place | Encoding |
|---|---|
| JSON request/response bodies | base64url, no padding |
| Path/query parameters | lowercase hex |
| UI display | lowercase hex, truncated `abcd1234…ef90` (first 8, last 4) |

---

## 9. On-chain contract interfaces (the ABI freeze)

Backend A implements these exactly. Backend B writes its client against them on
day one. Argument order is part of the contract.

### 9.1 `supplier_registry`

```rust
// ── writes ──
fn register_supplier(
    env: Env,
    admin: Address,                  // require_auth
    supplier_id: BytesN<32>,
    mldsa_public_key: BytesN<1952>,
    payout_destination: Address,
    metadata_hash: BytesN<32>,
) -> Result<(), Error>;

/// Supplier-initiated. Verifies ML-DSA-65 over section 8.3's message.
/// Panics (not returns) if the signature is bad — that IS the authorization.
fn request_destination_change(
    env: Env,
    supplier_id: BytesN<32>,
    new_destination: Address,
    nonce: u64,
    signature: BytesN<3309>,
) -> Result<(), Error>;

/// Buyer-initiated second factor. `approver` must be the account named by
/// set_approver, and the supplier must not be suspended.
fn approve_destination_change(
    env: Env,
    approver: Address,               // require_auth
    supplier_id: BytesN<32>,
) -> Result<Address, Error>;         // returns the new active destination

fn suspend_supplier(env: Env, admin: Address, supplier_id: BytesN<32>) -> Result<(), Error>;
/// Lifts a suspension. Sets last_change_at, so older approvals stay stale.
fn reactivate_supplier(env: Env, admin: Address, supplier_id: BytesN<32>) -> Result<(), Error>;

/// Names the buyer account that approve_destination_change accepts. Admin only.
fn set_approver(env: Env, admin: Address, approver: Address) -> Result<(), Error>;
fn get_approver(env: Env) -> Option<Address>;

// ── reads ──
fn get_supplier(env: Env, supplier_id: BytesN<32>) -> Result<Supplier, Error>;
fn get_destination(env: Env, supplier_id: BytesN<32>) -> Result<Address, Error>;
fn get_pending_change(env: Env, supplier_id: BytesN<32>) -> Option<PendingChange>;
/// Last nonce used, INCLUDING a pending request. Always sign with this + 1.
/// A newer request replaces a pending one, whose signature is then dead.
fn get_nonce(env: Env, supplier_id: BytesN<32>) -> u64;
/// The exact 87 bytes of section 8.3, to check an off-chain signer against.
fn dest_change_message(env: Env, supplier_id: BytesN<32>, new_destination: Address, nonce: u64) -> Bytes;
fn registry_hash(env: Env, supplier_id: BytesN<32>) -> Result<BytesN<32>, Error>;
```

### 9.2 `invoice_registry`

```rust
fn submit_invoice(
    env: Env,
    submitter: Address,              // require_auth, must be the admin
    invoice_hash: BytesN<32>,
    supplier_id: BytesN<32>,
    amount_minor: i128,
    currency: Symbol,
    beneficiary: Address,
    due_date: u64,
    doc_sha256: BytesN<32>,
) -> Result<(), Error>;

/// Names the settlement contract, the only caller mark_settled accepts. Admin only.
fn set_settler(env: Env, admin: Address, settler: Address) -> Result<(), Error>;
/// tx_ref is the verdict id: a contract cannot know its own transaction hash.
fn mark_settled(env: Env, caller: Address, invoice_hash: BytesN<32>, tx_ref: BytesN<32>) -> Result<(), Error>;
fn get_invoice(env: Env, invoice_hash: BytesN<32>) -> Result<InvoiceRecord, Error>;
fn exists(env: Env, invoice_hash: BytesN<32>) -> bool;
```

### 9.3 `payment_policy`

```rust
fn set_policy(
    env: Env,
    admin: Address,                  // require_auth
    supplier_id: BytesN<32>,
    max_amount_minor: i128,
    allowed_currencies: Vec<Symbol>,
    cooldown_secs: u64,              // min seconds since last destination change
) -> Result<BytesN<32>, Error>;      // returns policy_hash

/// Computes and STORES a verdict. The invoice must already be in
/// invoice_registry, and every argument must match that record, otherwise
/// InvoiceMismatch. No auth needed: paying is what the buyer signs.
///
/// A refusal is a normal result: allowed = false, with reason one of
/// SUPPLIER_SUSPENDED, BENEFICIARY_MISMATCH, AMOUNT_OVER_POLICY,
/// CURRENCY_NOT_ALLOWED, COOLDOWN_ACTIVE (OK when allowed).
/// ttl_secs is capped at 24 hours.
fn evaluate(
    env: Env,
    invoice_hash: BytesN<32>,
    supplier_id: BytesN<32>,
    beneficiary: Address,
    amount_minor: i128,
    currency: Symbol,
    ttl_secs: u64,
) -> Result<Verdict, Error>;

fn get_verdict(env: Env, verdict_id: BytesN<32>) -> Result<Verdict, Error>;
fn policy_hash(env: Env, supplier_id: BytesN<32>) -> Result<BytesN<32>, Error>;
```

### 9.4 `settlement`

```rust
fn execute_payment(
    env: Env,
    payer: Address,                  // require_auth — the buyer smart account
    invoice_hash: BytesN<32>,
    verdict_id: BytesN<32>,
    token: Address,                  // must be get_token(invoice currency)
) -> Result<i128, Error>;            // returns amount actually transferred

/// Names the one token that pays invoices in this currency. Admin only.
fn set_token(env: Env, admin: Address, currency: Symbol, token: Address) -> Result<(), Error>;
fn get_token(env: Env, currency: Symbol) -> Result<Address, Error>;
```

`execute_payment` re-reads the registry and **re-checks the verdict against live
state**. It refuses if: the verdict was a refusal, has expired or is for another
invoice, `registry_hash` or `policy_hash` no longer matches, the invoice is already
settled, `beneficiary != get_destination(supplier_id)`, or the token is wrong. This
is the TOCTOU guard and it is the thing we demo.

**`confidential_settlement`** pays with a hidden amount. It is a separate contract, and
these invoices are never submitted or evaluated on-chain, because that would show the
amount. See `BACKEND-A-CHANGES.md` 1.9.

```rust
fn execute_confidential_payment(
    env: Env,
    payer: Address,                  // require_auth
    payment_ref: BytesN<32>,         // sha256(invoice_hash + 32 random bytes)
    supplier_id: BytesN<32>,         // paid at get_destination(supplier_id)
    data: Bytes,                     // encrypted amount and proof, from the SDK
) -> Result<(), Error>;

fn is_paid(env: Env, payer: Address, payment_ref: BytesN<32>) -> bool;
fn get_token(env: Env) -> Result<Address, Error>;
```

### 9.5 Events — Backend B indexes these

```
("payeeproof", "supplier_registered")   → (supplier_id, destination)
("payeeproof", "supplier_suspended")    → (supplier_id)
("payeeproof", "supplier_reactivated")  → (supplier_id)
("payeeproof", "approver_changed")      → (approver)
("payeeproof", "dest_change_requested") → (supplier_id, new_destination, nonce)
("payeeproof", "dest_change_approved")  → (supplier_id, old_destination, new_destination)
("payeeproof", "invoice_submitted")     → (invoice_hash, supplier_id, amount_minor)
("payeeproof", "verdict_issued")        → (verdict_id, invoice_hash, allowed: bool)
("payeeproof", "payment_blocked")       → (invoice_hash, reason: Symbol)   // from payment_policy
("payeeproof", "payment_settled")       → (invoice_hash, amount_minor, token)
("payeeproof", "confidential_payment")  → (payment_ref, supplier_id, payer)   // from confidential_settlement
```

> ⚠️ Testnet RPC `getEvents` serves roughly **7 days** of history. The
> confidential-token SDK calls this out explicitly and it applies to our own events
> too. For a 30-hour hackathon it is irrelevant, but Backend B must not architect
> as if events are permanent, and the reconciliation page reads from Postgres, not
> from a full event replay.

---

## 10. REST API contract

Base: `http://localhost:3001/api/v1`. Backend B owns it. Frontend codes against it
from hour zero using the MSW fixtures in `apps/web/mocks/`.

**Envelope — every response, success or failure:**

```ts
type ApiResponse<T> =
  | { ok: true;  data: T;  meta?: { requestId: string; tookMs: number } }
  | { ok: false; error: { code: string; message: string; details?: unknown };
      meta?: { requestId: string } };
```

| Method | Path | Body / Query | Returns |
|---|---|---|---|
| `GET` | `/health` | — | `{ status, chain, db, redis, protocol }` |
| `GET` | `/config` | — | contract IDs + network, for the FE |
| `POST` | `/suppliers` | `{ legalName, taxId, payoutDestination, mldsaPublicKey }` | `Supplier` |
| `GET` | `/suppliers` | `?status=&q=&page=` | `{ items: Supplier[], total }` |
| `GET` | `/suppliers/:supplierId` | — | `Supplier` |
| `POST` | `/suppliers/:supplierId/keys` | `{}` | `{ supplierId, mldsaPublicKey, seedRef }` — **dev only, generates a demo keypair** |
| `POST` | `/suppliers/:supplierId/destination-change` | `{ newDestination, signature, nonce }` | `{ pending: PendingChange, txHash }` |
| `POST` | `/suppliers/:supplierId/destination-change/approve` | `{ authEntryXdr }` | `{ destination, txHash }` |
| `POST` | `/suppliers/:supplierId/suspend` | `{}` | `Supplier` |
| `POST` | `/invoices` | multipart: `file`, `supplierId?` | `{ invoiceId, status: 'UPLOADED', jobId }` |
| `GET` | `/invoices` | `?status=&supplierId=&page=` | `{ items: Invoice[], total }` |
| `GET` | `/invoices/:invoiceId` | — | `Invoice & { findings, extraction, verdict }` |
| `GET` | `/invoices/:invoiceId/document` | — | the original file stream |
| `POST` | `/invoices/:invoiceId/screen` | `{}` | `{ findings: FraudFinding[], status }` |
| `POST` | `/invoices/:invoiceId/approve` | `{ authEntryXdr, confirmText? }` | `{ verdictId, status: 'APPROVED' }` |
| `POST` | `/invoices/:invoiceId/pay` | `{ mode: 'public'\|'confidential', authEntryXdr }` | `{ txHash, status }` |
| `GET` | `/verdicts/:verdictId` | — | `Verdict` |
| `GET` | `/treasury` | — | `{ balances, blendPosition, yieldApy }` |
| `POST` | `/treasury/supply` | `{ amountMinor }` | `{ txHash }` |
| `POST` | `/treasury/withdraw` | `{ amountMinor }` | `{ txHash }` |
| `GET` | `/treasury/cctp/:txHash` | — | `{ state, attestation? }` |
| `POST` | `/treasury/cctp/mint` | `{ message, attestation }` | `{ txHash }` |
| `GET` | `/rates?base=EUR&quote=USD` | — | `{ price, decimals, timestamp, source }` |
| `GET` | `/reconciliation` | `?from=&to=` | `{ rows: ReconRow[], summary }` |
| `GET` | `/audit` | `?invoiceId=` | `{ entries: AuditEntry[] }` |
| `GET` | `/agent/catalog` | — | the x402/MPP service catalog |
| `GET` | `/agent/supplier-verification/:supplierId` | — | **402 gated**, returns a verification attestation |

**Rules the frontend relies on:**

1. `POST /invoices` returns immediately with `status: 'UPLOADED'` and a `jobId`.
   Extraction is async. The UI polls `GET /invoices/:id` or subscribes to SSE.
2. Any route that moves money returns a `txHash` the UI can link to the explorer.
3. `authEntryXdr` is a base64 XDR `SorobanAuthorizationEntry` signed by the user's
   passkey in the browser. Backend B assembles, simulates and submits. The browser
   never sees a secret key; Backend B never sees a passkey.
4. Validation errors return HTTP 422 with `error.details` as a zod flatten.

---

## 11. WebSocket / SSE events

`GET /api/v1/stream` (SSE). Backend B pushes, Frontend subscribes. Event names
mirror section 9.5 plus pipeline events:

```
invoice.uploaded      { invoiceId }
invoice.extracting    { invoiceId, step: 'ocr'|'llm'|'normalise' }
invoice.extracted     { invoiceId, extraction }
invoice.screened      { invoiceId, findings, status }
invoice.blocked       { invoiceId, code, expected, observed }
invoice.approved      { invoiceId, verdictId }
invoice.settled       { invoiceId, txHash, amountMinor }
supplier.change_requested { supplierId, newDestination }
supplier.change_approved  { supplierId, destination, txHash }
proof.started         { invoiceId, circuit }
proof.ready           { invoiceId, circuit, ms }
```

If SSE becomes a time sink, **fall back to 2-second polling** and delete the
endpoint. This is explicitly allowed; do not let a transport choice cost us the
demo. Decide by checkpoint X2.

---

## 12. Error code table

Rust `#[contracterror]` values and their API equivalents. Frontend maps codes to
copy; it never parses messages.

| # | Rust variant | API `error.code` | UI message |
|---|---|---|---|
| 1 | `NotInitialized` | `NOT_INITIALIZED` | Contract not initialised |
| 2 | `AlreadyInitialized` | `ALREADY_INITIALIZED` | Already initialised |
| 3 | `Unauthorized` | `UNAUTHORIZED` | You are not allowed to do that |
| 4 | `SupplierNotFound` | `SUPPLIER_NOT_FOUND` | Supplier is not registered |
| 5 | `SupplierExists` | `SUPPLIER_EXISTS` | Supplier already registered |
| 6 | `SupplierSuspended` | `SUPPLIER_SUSPENDED` | Supplier is suspended |
| 7 | `InvalidNonce` | `INVALID_NONCE` | Replay detected — refresh and retry |
| 8 | `NoPendingChange` | `NO_PENDING_CHANGE` | Nothing to approve |
| 9 | `InvoiceNotFound` | `INVOICE_NOT_FOUND` | Invoice not found |
| 10 | `InvoiceExists` | `INVOICE_EXISTS` | Duplicate invoice |
| 11 | `InvoiceAlreadySettled` | `INVOICE_ALREADY_SETTLED` | Already paid |
| 12 | `BeneficiaryMismatch` | `BENEFICIARY_MISMATCH` | **Payment blocked: the invoice pays an address this supplier never authorised** |
| 13 | `AmountOverPolicy` | `AMOUNT_OVER_POLICY` | Amount exceeds the approved limit |
| 14 | `CurrencyNotAllowed` | `CURRENCY_NOT_ALLOWED` | Currency not permitted for this supplier |
| 15 | `VerdictExpired` | `VERDICT_EXPIRED` | Approval expired — re-screen |
| 16 | `VerdictStale` | `VERDICT_STALE` | **Supplier details changed after approval — re-approval required** |
| 17 | `VerdictNotFound` | `VERDICT_NOT_FOUND` | Approval not found |
| 18 | `CooldownActive` | `COOLDOWN_ACTIVE` | Destination changed too recently |
| 19 | `ProofInvalid` | `PROOF_INVALID` | Proof rejected |
| 20 | `OracleStale` | `ORACLE_STALE` | Price feed is stale |
| 21 | `DestinationCommitMismatch` | `DESTINATION_COMMIT_MISMATCH` | Reserved, not used |
| 22 | `PolicyNotFound` | `POLICY_NOT_FOUND` | No payment policy set for this supplier |
| 23 | `InvalidAmount` | `INVALID_AMOUNT` | Amount must be greater than zero |
| 24 | `InvoiceMismatch` | `INVOICE_MISMATCH` | Details do not match the recorded invoice |
| 25 | `TokenNotAllowed` | `TOKEN_NOT_ALLOWED` | This token cannot pay this invoice |
| 26 | `TransferFailed` | `TRANSFER_FAILED` | Transfer failed. Check the balance and the trustlines |

Codes 12 and 16 are the two the demo turns on. Their copy is final — write it into
the UI exactly as above.

---

## 13. Deliverable gates (strict)

**A gate is not "I pushed code". A gate is "the named artefact exists and the named
command passes on a teammate's machine."** No gate, no merge. The two backends do
not wire together until A and B have both cleared their gate 8.

### Backend A — contracts & crypto

| Gate | Deliverable | Proof of done |
|---|---|---|
| **A1** | Cargo workspace builds | `cargo build --target wasm32v1-none --release` exits 0 |
| **A2** | `contracts/deployments/testnet.json` with placeholders committed | file exists, B can import it |
| **A3** | `packages/contract-clients` publishes typed stubs (may be hand-written first) | B's `pnpm -F api typecheck` passes |
| **A4** | `supplier_registry` deployed | contract ID in `testnet.json`, `get_supplier` returns on testnet |
| **A5** | **ML-DSA parity test green** | `pnpm -F mldsa test` — TS-built message byte-identical to Rust, and a TS-signed sig verifies on-chain |
| **A6** | `invoice_registry` deployed | `submit_invoice` tx hash in `deployments/txs.md` |
| **A7** | `payment_policy` deployed, `evaluate` returns a Verdict | verdict id readable via `get_verdict` |
| **A8** | `settlement` deployed, **blocks a mismatched beneficiary on-chain** | failing tx hash + passing tx hash, both recorded |
| **A9** | Noir circuit compiles, VK registered | `nargo compile` + VK bytes in `circuits/vks/` |
| **A10** | `po_range_verifier` deployed, verifies a real proof on testnet | tx hash |
| **A11** | `oracle_adapter` deployed (Reflector or mock) | `lastprice` returns via our adapter |
| **A12** | `treasury_adapter` deployed, Blend supply works | tx hash |
| **A13** | Confidential suite deployed, `register` + `deposit` work | 3 contract IDs + tx hashes |
| **A14** | `deploy_all.sh` is idempotent and seeds the demo | fresh run produces a working demo state |

### Backend B — services & intelligence

| Gate | Deliverable | Proof of done |
|---|---|---|
| **B1** | Fastify boots, `/health` green | `curl localhost:3001/api/v1/health` |
| **B2** | **All routes in section 10 exist and return typed fixtures** | FE flips `NEXT_PUBLIC_API_MOCK=false` and nothing 404s |
| **B3** | Prisma schema migrated, seed runs | `pnpm -F api db:seed` |
| **B4** | **ML-DSA signing works end-to-end** | TS-signed destination change accepted on testnet |
| **B5** | Upload → OCR → LLM → normalised extraction | an invoice PDF yields correct `amount_minor`, `beneficiary`, `invoice_number` |
| **B6** | Fraud engine emits all 7 finding codes | unit tests, one per code |
| **B7** | **Tampered invoice is BLOCKED with `BENEFICIARY_MISMATCH`** | integration test + a recorded run |
| **B8** | Smart-account auth assembly + submit works | a passkey-signed invocation lands on testnet |
| **B9** | MPP charge-mode 402 gate works | an agent script pays 0.01 USDC and gets the resource |
| **B10** | Prover service returns a valid UltraHonk proof | proof accepted by A10's verifier |
| **B11** | Confidential deposit + transfer via SDK | tx hashes |
| **B12** | CCTP attestation poller + `mint_and_forward` | tx hash, or documented as unexercised |
| **B13** | Reconciliation + audit endpoints return real rows | screenshot-able |
| **B14** | `pnpm demo` orchestrates the whole script | runs cold, start to finish |

### Frontend

| Gate | Deliverable | Proof of done |
|---|---|---|
| **F1** | Next.js app shell + nav + theme | `pnpm -F web dev` renders every route |
| **F2** | All 9 pages exist with real layout against mocks | click-through with `API_MOCK=true` |
| **F3** | Passkey onboarding creates a smart account | `C...` address shown in the header |
| **F4** | Supplier CRUD wired to live API | real data |
| **F5** | Invoice upload + live extraction states | progress visible |
| **F6** | **Fraud Center renders the block, side by side** | expected vs observed, red state |
| **F7** | Approvals: passkey signs, tx hash shown | explorer link works |
| **F8** | Payment executes and the invoice flips to SETTLED | explorer link |
| **F9** | Browser prover runs with COOP/COEP | proof generated client-side |
| **F10** | Treasury + Agent + Recon + Audit pages live | real data |
| **F11** | Demo mode: one-button scripted walkthrough | the judge path |

### Cross-team

| Gate | Deliverable |
|---|---|
| **X1** | `.env.example` complete, `pnpm install` clean from root |
| **X2** | SSE-or-polling decision made and implemented |
| **X3** | **README.md + AGENTS.md: what it does, who it's for, how to run, one command, contract IDs, tx hashes** |
| **X4** | Public repo, open-source licence, no secrets in history |
| **X5** | BUIDL submitted on DoraHacks with repo + live link |

---

## 14. Integration checkpoints

Hard wall-clock checkpoints. At each one, all three stop, run the integration
command, and fix the seam before continuing. **These are more important than any
individual feature.**

| Checkpoint | When | What must be true |
|---|---|---|
| **CP0** | +0h | 00-CONTRACT read by all three. Repo scaffolded. X1 done. |
| **CP1** | +6h | A4+A5, B2+B3, F1+F2. Frontend talks to a real API with mock chain. |
| **CP2** | +12h | A8, B7, F6. **The block works end to end.** If only this works, we still submit something that demos. |
| **CP3** | +18h | A10–A12, B8–B10, F7–F8. Payment + proof + treasury live. |
| **CP4** | +24h | A13, B11–B12, F9–F10. Confidential + cross-chain in. |
| **CP5** | +27h | X3. README frozen. `pnpm demo` green from a cold clone. |
| **CP6** | +29h | X5. Submitted. Stop building. |

**CP2 is the one that matters.** The judging rubric weights a working product
highest, and the fraud block is the whole pitch. If we reach CP2 and everything
after it slips, we have a submittable, defensible project. Protect CP2 with your
life; everything after it is upside.

---

## 15. Git workflow

```
main                      # always green, always demoable
├── feat/a-<thing>        # Backend A
├── feat/b-<thing>        # Backend B
└── feat/f-<thing>        # Frontend
```

- Small commits, conventional prefixes: `feat(a):`, `fix(b):`, `docs:`.
- **Never** force-push `main`.
- `main` must build at every checkpoint. If your branch breaks `main`, revert
  first and fix second.
- `.gitignore` must include `.env`, `*.wasm` (except pinned VKs), `target/`,
  `node_modules/`, `.next/`, `uploads/`, `*.seed`.
- Before CP5, run `git log -p | grep -iE 'SA-Z2-7{55}|api[_-]?key|secret'` and
  confirm nothing leaked. A committed secret in history fails X4 and looks awful
  to a code-quality judge.

---

## 16. Demo script (the thing judges watch)

One invoice. One attack. One prevented payment. Every step produces a visible
artefact. Total runtime target: **under 4 minutes**.

| # | Step | Visible artefact | Owner |
|---|---|---|---|
| 1 | Buyer signs in with a passkey | `C...` smart account in the header | F3 |
| 2 | Register supplier "Northwind Components" with its ML-DSA-65 key | `supplier_registered` tx hash | A4, B4 |
| 3 | Upload the legitimate $5,000 invoice | extraction fields fill in live | B5, F5 |
| 4 | Screen it — clean | green VERIFIED badge | B6, F6 |
| 5 | Upload the **tampered** invoice: same supplier, same amount, **attacker's payout address** | Fraud Center shows expected vs observed, side by side | B7, F6 |
| 6 | Try to pay it | **blocked**, `BENEFICIARY_MISMATCH`, and the on-chain guard rejects it too — show the failing simulation | A8, F6 |
| 7 | Supplier performs a *legitimate* destination change, signed with ML-DSA-65 | `dest_change_requested` tx hash | A5, B4 |
| 8 | Buyer approves it with the passkey | `dest_change_approved` tx hash | A4, F7 |
| 9 | Pay the now-valid invoice | `payment_settled` tx + explorer link | A8, F8 |
| 10 | Show the stale-verdict guard: approve, then change the destination, then try to pay | `VERDICT_STALE` | A8 |
| 11 | Pay a supplier confidentially — amount hidden on-chain, auditor opens it | explorer shows no amount; auditor view does | A13, B11, F9 |
| 12 | An AI agent pays 0.01 USDC for a supplier-verification attestation | 402 → paid → attestation JSON | B9 |

Steps 1–9 are the submission demo. 10–12 are the "and it also does this" tail.
**If you are short on time, cut from 12 upward, never from the bottom.**

---

## 17. Submission checklist

Straight from the event's stated requirements. Backend B owns this; all three sign off.

- [ ] **Public open-source repo** (GitHub), full source code
- [ ] **README** covering: what it does, who it is for, how to run it
- [ ] Anything unfinished is **labeled unfinished**
- [ ] **Running on Stellar testnet**, with **contract IDs and transaction hashes**
      included for verification
- [ ] **"How to run"** section (README or `AGENTS.md`): setup steps, environment
      variables (no secrets), and a **single command** to start the demo
- [ ] Live link (optional but we will have one — Vercel)
- [ ] Demo video (optional — record only if CP5 lands early)
- [ ] Agreed to the Official Rules on DoraHacks
- [ ] BUIDL submitted before **2026-12-29 20:00 UTC**

### The one command

```bash
pnpm demo
```

It must: install, migrate, seed, start API + worker + web, and print the demo URL
plus the three seeded contract IDs. If a judge has to run four commands, we lose
points we cannot afford.

### README opening paragraph — write it early, not at hour 29

> PAYEEPROOF stops invoice-fraud payments before the money moves. A supplier's
> payout address is bound to a post-quantum ML-DSA-65 key verified on-chain by
> Soroban's Protocol 30 host functions, so changing where a supplier gets paid
> requires a signature the attacker cannot forge plus a passkey approval from the
> buyer. An AI pipeline extracts invoice fields; the on-chain policy engine refuses
> to settle to any address the supplier never authorised — and refuses again if the
> supplier's details changed after approval. Built for finance and accounts-payable
> teams at companies that pay suppliers in stablecoins.

---

**End of 00-CONTRACT.md.** Next: `BACKEND-A-CONTRACTS.md`, `BACKEND-B-SERVICES.md`,
`FRONTEND.md`.
