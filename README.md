<img src="Docs/logo.svg" width="96" alt="PAYEEPROOF logo">

# PAYEEPROOF

> **Pay who you meant to pay.** Invoice fraud changes one line: where the money
> goes. PAYEEPROOF locks that line to the supplier's own key on Stellar.

Someone edits the payout address on a real invoice and sends it on. The supplier is
real and the amount matches, so it gets paid, and a stablecoin payment can't be
called back.

PAYEEPROOF keeps each supplier's payout address in a Soroban contract. To change it,
the supplier has to sign with a post-quantum key (ML-DSA-65) and the buyer has to
approve. The contract that moves the money then checks that address again, so an
edited invoice doesn't get paid.

**[Try it live](https://payeeproof-self.vercel.app)** (Stellar testnet). The server sleeps when nobody uses it, so the
first load can take a minute or more.

![How PAYEEPROOF works: an invoice is read, its address is compared with the one stored on Stellar, the buyer approves, and the contract checks the address again before paying. A changed address is blocked unless the supplier signs for it.](Docs/how-it-works.png)

| Question | Short answer | Check it |
|---|---|---|
| Does it work? | By 1 January 2027 the live contracts had settled 29 payments and accepted 6 address changes signed with ML-DSA-65 | [On-chain proof](#verify-it-on-chain), [live app](https://payeeproof-self.vercel.app) |
| What is new? | The contract itself verifies a post-quantum signature before an address can change. The AI can stop a payment, but never cause one | [`supplier_registry`](backend/contracts/supplier-registry/src/lib.rs), [`decision.ts`](backend/api/src/services/decision.ts) |
| Who is it for? | Finance teams that pay suppliers in stablecoins | [Who it's for](#who-its-for) |
| Is it tested? | 236 tests: 163 in TypeScript and 73 for the contracts. No keys or Docker needed | [Run the tests](#3-run-the-tests) |
| Is it secure? | We reviewed all eight of our contracts ourselves and wrote down what we found. It has not been audited | [Security review](Docs/SECURITY-REVIEW.md) |
| Could it run on mainnet? | It is designed for it. Protocol 30, USDC and CCTP are already live there, and the changes we need first are listed in our [fix plan](Docs/SECURITY-REVIEW.md#fix-plan) | [Ready for mainnet?](#ready-for-mainnet) |

## Who it's for

Finance and accounts-payable teams at companies that pay suppliers in stablecoins.

Criminals took about $3 billion this way in 2025, counting only what was reported to
the FBI ([IC3 report](https://www.ic3.gov/AnnualReport/Reports/2025_IC3Report.pdf)).
Banks can match a payee's name to an account number. A wallet address has no name
attached, so stablecoin payments have no such check. What is left is calling the
supplier, which works only when someone remembers to.

With PAYEEPROOF, a clean invoice needs no extra step. A changed address stops the
payment until the real supplier signs for it.

## What it does

- **Reads an invoice** from an upload or an email, and compares it with what the
  contract says right now. Seven fraud checks, no cached copy.
- **Blocks a swapped address**, and shows the expected and the received one side by side.
- **Checks again when the money moves.** An approval is tied to the exact supplier
  record it was made against. If that record changes, `settlement` refuses to pay.
- **Never pays an invoice twice**, even if a copy comes with a corrected address.
- **Pays clean invoices by itself**, inside a limit the buyer signed. See
  [Autopilot](#autopilot-the-ai-can-say-no-never-yes).
- **Finds the money it needs.** It swaps USDC for EURC when a supplier bills in
  euros, and brings USDC from Ethereum Sepolia through Circle's CCTP when the Stellar
  balance is short.
- **Answers questions about its records.** The copilot can only read. It has no tool
  that approves, pays or changes anything.

## How to run

| | [Live site](https://payeeproof-self.vercel.app) | Your computer |
|---|---|---|
| Screening an invoice and blocking a swapped address | Yes | Yes, no keys |
| Signed address change, approval and payment | Shown on 1 January 2027, ending in [this payment](https://stellar.expert/explorer/testnet/tx/8c212c7792e574cedf5f2200566032ee2ebef44d0dc613e6a35311675a568e34) | Yes, with your own test wallets ([part 2](#2-make-payments-too-your-own-test-wallets)) |
| AI copilot and autopilot | No | With an OpenAI key in `LLM_API_KEY` |
| Invoices by email | No | With `INBOX_EMAIL` and `INBOX_APP_PASSWORD` |
| USDC from Ethereum Sepolia (CCTP) | No | With a funded `EVM_PRIVATE_KEY` |
| Confidential payments | No, contracts only | `cargo test -p payeeproof-confidential-settlement` in `backend/contracts` |

### 1. See the fraud block (no keys)

```bash
git clone https://github.com/clatsonin/Payeeproof.git
cd Payeeproof
pnpm demo
```

You need **Node 22.12+**, **pnpm 9**, **Docker** and **Python 3.11+**. It takes a few
minutes the first time. `pnpm demo` installs everything, starts Postgres and Redis,
and runs the API, the worker and the web app.

Open **http://localhost:3000** and press **Run demo**. It uploads a real invoice and
an edited copy, and checks both against the live testnet contracts. The real one
becomes `VERIFIED`. The copy becomes `BLOCKED` with `BENEFICIARY_MISMATCH`. The steps
after that sign transactions, so they need part 2.

The same check from a second terminal, with assertions:

```bash
pnpm -F @payeeproof/api demo:block
```

### 2. Make payments too (your own test wallets)

Our signing keys are not in the repo. These commands create your own contracts,
wallets and test USDC on testnet, in about five minutes. You also need
[Rust](https://rustup.rs), the
[Stellar CLI](https://developers.stellar.org/docs/tools/cli) and `jq`.

```bash
pnpm install
pnpm chain:deploy -- --fresh    # your own set of contracts
pnpm chain:seed                 # wallets, test USDC, the demo supplier; fills in .env
pnpm demo
```

Now **Run demo** goes all the way: the supplier signs a new address, the buyer
approves it, and the invoice is paid. `pnpm -F @payeeproof/api demo:full` does the
same in the terminal and prints every transaction hash.

### 3. Run the tests

No Docker, keys or network needed:

```bash
pnpm install
cp .env.example .env                     # skip this if you already have a .env
pnpm -F @payeeproof/api db:generate
pnpm typecheck && pnpm test              # 163 tests; one is skipped without Postgres and Redis

cd backend/contracts && cargo test --workspace                 # 68 tests
cd po-range-verifier && cargo test                             # 5 tests
```

### Good to know

- **Just the web app:** it also runs alone on sample data. See
  [`frontend/README.md`](frontend/README.md).
- **Settings** are listed in [`.env.example`](.env.example), with testnet values only.
  Contract IDs come from
  [`testnet.json`](backend/contracts/deployments/testnet.json).
- **OpenAI key (optional):** `LLM_API_KEY` adds a vision model that reads the page, and
  switches on autopilot and the copilot. Each upload then makes at least two paid
  requests. Without it, invoices are read from the PDF's own text.
- **Scans and photos** need
  [Tesseract](https://tesseract-ocr.github.io/tessdoc/Installation.html).
- **Busy ports:** if 5432, 6379 or 3000 is taken, the demo picks the next free one and
  prints the address.

## Verify it on-chain

The live contracts on Stellar testnet, deployed on 29 December 2026:

| Contract | Testnet ID |
|---|---|
| `supplier_registry` | [`CADXQ3MZVHMXQPLH7N35UCU5KNCFI4HP2YNSC54E7LWXDT7O2FAODXYI`](https://stellar.expert/explorer/testnet/contract/CADXQ3MZVHMXQPLH7N35UCU5KNCFI4HP2YNSC54E7LWXDT7O2FAODXYI) |
| `invoice_registry` | [`CDOGKSIGGELFU4KMP65TER33ZQNKMTCONCKNQF64LMQ72I3NHZR5SMXC`](https://stellar.expert/explorer/testnet/contract/CDOGKSIGGELFU4KMP65TER33ZQNKMTCONCKNQF64LMQ72I3NHZR5SMXC) |
| `payment_policy` | [`CBQTY35PYDBBC4YHYWBMWLCQFRAKUN7FFSODV72TGOAQANCIKVINTOAP`](https://stellar.expert/explorer/testnet/contract/CBQTY35PYDBBC4YHYWBMWLCQFRAKUN7FFSODV72TGOAQANCIKVINTOAP) |
| `settlement` | [`CBAWZH7JEUXGGFTGK7USOVPK22AMTC46SGLP3GU7P2FB5DNLSGAUD3ZW`](https://stellar.expert/explorer/testnet/contract/CBAWZH7JEUXGGFTGK7USOVPK22AMTC46SGLP3GU7P2FB5DNLSGAUD3ZW) |

<details>
<summary>The other contracts</summary>

| Contract | Testnet ID |
|---|---|
| `po_range_verifier` | [`CB4TNS2354AK76FEIGXV5P74EDKIXHX5UMBXVTJISPKJ77A5TOHR47KO`](https://stellar.expert/explorer/testnet/contract/CB4TNS2354AK76FEIGXV5P74EDKIXHX5UMBXVTJISPKJ77A5TOHR47KO) |
| `oracle_adapter` | [`CDC2SBKIXTTSN4QTVXH24RA2N6UBQLJLTO5Z3IZYKRTUMFASFO33PVVK`](https://stellar.expert/explorer/testnet/contract/CDC2SBKIXTTSN4QTVXH24RA2N6UBQLJLTO5Z3IZYKRTUMFASFO33PVVK) |
| `treasury_adapter` | [`CBXYRP7VU4HLCYYPGY3QIQVV26HREAAWF622WE4SGFBG4CTQ2CH3G5AA`](https://stellar.expert/explorer/testnet/contract/CBXYRP7VU4HLCYYPGY3QIQVV26HREAAWF622WE4SGFBG4CTQ2CH3G5AA) |
| `confidential_token` | [`CAHUGEHHRPIGGUQDLKHHBQVNFMZOZ75E4MMPQAUOIDBCARSPC4YDX7JJ`](https://stellar.expert/explorer/testnet/contract/CAHUGEHHRPIGGUQDLKHHBQVNFMZOZ75E4MMPQAUOIDBCARSPC4YDX7JJ) |
| `confidential_verifier` | [`CBZ53AO75K7VMYDLMPVUXQG7JFZ4PYY77P5DV6WEUPFTSADVZV2F4PBL`](https://stellar.expert/explorer/testnet/contract/CBZ53AO75K7VMYDLMPVUXQG7JFZ4PYY77P5DV6WEUPFTSADVZV2F4PBL) |
| `confidential_auditor` | [`CDNJYGMBKG6F5Q2O36DPPQVSOY6COVLQAVI7K33ENYPL4BZMMXFDEZ5V`](https://stellar.expert/explorer/testnet/contract/CDNJYGMBKG6F5Q2O36DPPQVSOY6COVLQAVI7K33ENYPL4BZMMXFDEZ5V) |
| `confidential_settlement` | [`CDKLMDHRU6LW4JUP33CS2S6ARAOJSJQDGRTINLDV36UYYA2HZZTG2A7P`](https://stellar.expert/explorer/testnet/contract/CDKLMDHRU6LW4JUP33CS2S6ARAOJSJQDGRTINLDV36UYYA2HZZTG2A7P) |

</details>

**Protecting the address**

| What | Transaction |
|---|---|
| Supplier signs a new payout address with ML-DSA-65, and the contract verifies it | [`60059491…`](https://stellar.expert/explorer/testnet/tx/600594911ed17b35cb2a93759c2f0cb1377e677459ff14f61df7d047129148c0) |
| Buyer accepts that address, and only now does it count | [`47c7d2ae…`](https://stellar.expert/explorer/testnet/tx/47c7d2ae7d8d99fa686a0f72e62889038b86e2f5f2b40cf08ca6976b6f817f50) |
| `payment_policy` refuses an invoice with a swapped address, `BENEFICIARY_MISMATCH` ¹ | [`d82ffabd…`](https://stellar.expert/explorer/testnet/tx/d82ffabd576a1194270de99aa5c456a662e224e0fa53404e0cfbfdf8b74a119f) |

**Paying, from the four-invoice demo on 1 January 2027** (the second invoice is the
tampered one, so it has no payment)

| What | Transaction |
|---|---|
| Invoice 1: 5.00 USDC approved, then paid | [`55caab44…`](https://stellar.expert/explorer/testnet/tx/55caab44b4e92d684921e21e2a0f5d1b83f56be732f8d9899e515ea0d7129cc8), [`677b125f…`](https://stellar.expert/explorer/testnet/tx/677b125fd225fe141dfefa14876dbbe432ef1883fb8337cd8949a6d1835ca082) |
| Invoice 3: USDC swapped for EURC, then 4.60 EURC paid | [`1d26b022…`](https://stellar.expert/explorer/testnet/tx/1d26b022c04fd7f680f0077b54b1445708bc9cbee90dbc599edc266e56ee0ee2), [`ed93c71b…`](https://stellar.expert/explorer/testnet/tx/ed93c71b9d16dfe6200a0207be24c827e11868167f46f60ea38baeb9129010b5) |
| Invoice 4: USDC arrives from Ethereum Sepolia through CCTP | [`34091d42…`](https://stellar.expert/explorer/testnet/tx/34091d42974d319ab0f848365b4c8e8cb01dc81ab004346dd23ccace3c9db91e) |
| It is exchanged for the test USDC our invoices settle in, then 3.00 USDC paid | [`ee125353…`](https://stellar.expert/explorer/testnet/tx/ee12535373375a503d36a837841f4a6723a522f025b1652916dc66215cd93e98), [`d3960e4b…`](https://stellar.expert/explorer/testnet/tx/d3960e4bb0170d0676315a8a6fde4bb0f4ff0474152ab216018ad7e02f455035) |

**Everything else**

| What | Transaction |
|---|---|
| An AI agent pays 0.01 USDC for a supplier check | [`ab9c3f22…`](https://stellar.expert/explorer/testnet/tx/ab9c3f22f2415bd798a47b68fce0049304be7af873d572afc6a8696bf9f268c7) |
| Idle XLM lent to Blend through `treasury_adapter` | [`053dfc9f…`](https://stellar.expert/explorer/testnet/tx/053dfc9f524497faaf1ba9a978d27f2a66018588b69db42bc550dde3c3c35a8b) |
| A payment with a hidden amount, on our earlier confidential contracts | [`09e309f8…`](https://stellar.expert/explorer/testnet/tx/09e309f88469a95e686ad6398a7e57bf674d8511fe542aad8190c4f18c001849) |
| The UltraHonk verifier refuses a proof with one byte changed, so this one failed on purpose | [`20a4faf3…`](https://stellar.expert/explorer/testnet/tx/20a4faf397a8fc5555c3c8154d3d3389c9e6a2ab005bfa478e1ba8e65f4ddae5) |

¹ This ran on our earlier copy of `payment_policy`, `CAGVKWP6…SB2C`. It has the same
code hash as the live one, `e81cc191…1886`. The app normally checks with a free
simulation first, so a refusal leaves no transaction behind.

Full logs: [`txs.md`](backend/contracts/deployments/txs.md) for the contracts and
[`TXS.md`](backend/TXS.md) for the services.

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

**Why it checks twice.** A supplier can be fine when an invoice is approved and
changed by the time it is paid. Each approval stores a hash of the supplier record and
the policy. `settlement` compares both again before it pays, and refuses with
`VERDICT_STALE` if either moved.

**Why Stellar.** Protocol 30 can verify ML-DSA-65 inside a contract, so the rule
doesn't depend on our server. Path payments swap and deliver euros in one atomic
operation. CCTP brings USDC in from other chains.

## Autopilot: the AI can say no, never yes

```
pay  =  the buyer's signed limit allows it
        and the fraud rules allow it
        and the AI reviewer does not object
```

- **The limit** sets how much, in which currencies and until when, for each supplier.
  It is signed with the Stellar key that holds the money, and the signature is checked
  at the moment of paying. Edit the limit in the database and autopilot stops.
- **The AI reviewer** looks for things rules can't see, such as a pasted-in box or an
  unusual amount. It picks from a fixed list, and its arithmetic is checked in code.
- **If the AI can't be reached**, the invoice waits for a person.

[`decision.ts`](backend/api/src/services/decision.ts) holds only this logic.
[Its test](backend/api/test/decision.test.ts) runs 720 combinations and shows that
switching the AI on never adds a payment.

## Ready for mainnet?

What it depends on is already live on Stellar mainnet:

- **Protocol 30**, which lets a contract verify ML-DSA-65
- **Circle's USDC**, and [CCTP](https://stellar.org/blog/foundation-news/circle-cctp-is-live-on-stellar)
  to bring it in from other chains. `settlement.set_token` chooses which token pays
  each currency, so moving from our test USDC to Circle's is a setting, not new code.

Approving and paying one invoice cost about 0.07 XLM in network fees on testnet
([approval](https://stellar.expert/explorer/testnet/tx/55caab44b4e92d684921e21e2a0f5d1b83f56be732f8d9899e515ea0d7129cc8),
[payment](https://stellar.expert/explorer/testnet/tx/677b125fd225fe141dfefa14876dbbe432ef1883fb8337cd8949a6d1835ca082)).
We finished our own [security review](Docs/SECURITY-REVIEW.md) of all eight contracts.
Before launch on mainnet we will make the changes in its
[fix plan](Docs/SECURITY-REVIEW.md#fix-plan), which include switching the supplier's
signature from testnet to mainnet. Each side will sign with its own wallet, and an
outside firm should audit the contracts.

## Notes

- Testnet only, with our own test USDC and EURC.
- The demo server signs with the buyer's and supplier's test keys, and the API has no
  login. Approving with a passkey is not connected yet.
- Autopilot and the copilot need an OpenAI key. CCTP needs a funded `EVM_PRIVATE_KEY`.
- Confidential payments work in the contracts only. They hide the amount, not the
  addresses, and we make no zero-knowledge claim for the verifier.
- Agent payments use MPP, not x402.

## Where things are

| Folder | What is there |
|---|---|
| [`backend/`](backend/README.md) | contracts, API, worker, prover and shared packages |
| [`frontend/`](frontend/README.md) | the web app (Next.js) |
| [`Docs/`](Docs/00-CONTRACT.md) | the interfaces between the parts: functions, byte formats, API and error codes |
| [`AGENTS.md`](AGENTS.md) | the same run steps for coding agents, and more demos |

## Licence

Apache-2.0
