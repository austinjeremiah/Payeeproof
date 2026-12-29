# Backend A: what changed from the plan

The contracts differ from the original docs in the places listed here. Each
change fixes a security hole, a call that fails on the real network, or an
unclear rule.

**If another doc disagrees with this file, follow this file.**
`00-CONTRACT.md` is already updated. The code samples in
`BACKEND-A-CONTRACTS.md` are not, so don't copy from them.

- Live addresses: [`backend/contracts/deployments/testnet.json`](../backend/contracts/deployments/testnet.json)
- Transactions: [`backend/contracts/deployments/txs.md`](../backend/contracts/deployments/txs.md)
- Function signatures: [`00-CONTRACT.md` section 9](00-CONTRACT.md)

---

## 1. Backend B: what to do differently

| Phase | Your doc says | Do this instead |
|---|---|---|
| B4 | Sign, then submit the change | Same. `destChangeMessage` and `signDestChange` are ready in `@payeeproof/mldsa` |
| B4 | A nonce is "stored + 1" | Same, and `get_nonce` already counts a pending request. A newer request cancels the pending one |
| B7.2 | Write `invoiceHashOf` yourself | Import it from `@payeeproof/mldsa`. It is already checked against the Rust code, so skip the print-and-compare step |
| B7 | *(missing)* | **Call `submit_invoice` before `evaluate`.** Without it every `evaluate` fails with error 9. See 1.1 |
| B8.3 | The passkey signs `evaluate` | **The passkey signs `execute_payment`.** `evaluate` needs no signature, so it returns no auth entries. See 1.2 |
| B8 | *(missing)* | Make the buyer's smart account the approver. See 1.3 |
| B3 | Seed Northwind in the database | Use exactly `Northwind Components Ltd` and `GB-1234567`. The supplier ID is a hash of both |
| B14.1 | `bootstrap-keys` creates a new platform key | **Drop that step.** Our scripts create the right key. See 1.5 |
| B14.2 | Step 1 registers Northwind | `seed.sh` has already done it. Show that transaction, or treat error 5 as done |
| B14.2 | Step 6: paying the tampered invoice gives error 12 | Same, but call `submit_invoice` and `evaluate` on it first. `execute_payment` needs a verdict |

### 1.1 The calls, in order

```
submit_invoice   admin signs     record the invoice
evaluate         no signature    returns a verdict: allowed, or refused with a reason
execute_payment  buyer signs     pays, if the verdict is allowed and still current
```

- **Only the admin can call `submit_invoice`.** Otherwise a stranger could claim a
  real invoice's hash first, with a different amount.
- **The values you pass to `evaluate` must match the submitted invoice exactly**,
  or you get error 24.
- **Submit blocked invoices too**, if the supplier is registered. `evaluate` then
  puts the refusal on-chain, which is the proof we show the judges.
- **Don't flag an invoice as its own duplicate.** Once submitted, `exists` returns
  true for it. Skip the on-chain duplicate check if you have already submitted
  that invoice.
- **A refusal is not an error.** `evaluate` succeeds with `allowed: false` and one
  of these reasons:

| `verdict.reason` | Your finding code |
|---|---|
| `BENEFICIARY_MISMATCH` | same |
| `SUPPLIER_SUSPENDED` | same |
| `AMOUNT_OVER_POLICY` | same |
| `CURRENCY_NOT_ALLOWED` | `CURRENCY_MISMATCH` |
| `COOLDOWN_ACTIVE` | `DESTINATION_RECENTLY_CHANGED` |

### 1.2 Paying

```
execute_payment(payer, invoice_hash, verdict_id, token)
```

- `payer` is the buyer's smart account. This is the call the passkey signs.
- `token` must be the USDC address in `testnet.json` (`external.usdc_sac`). Read it
  from there, never hardcode it, because it will change (section 3).
- If anything about the supplier or the policy changed after the verdict, you get
  error 16. Call `evaluate` again.
- `invoice.settled_tx` holds the verdict ID. A contract can't know its own
  transaction hash, so save the hash from your submit response.

### 1.3 Who signs what

| Role | Signs | Set to now |
|---|---|---|
| Admin | `register_supplier`, `suspend_supplier`, `reactivate_supplier`, `submit_invoice`, `set_policy`, `set_token`, `set_approver` | `payeeproof-admin` wallet |
| Approver | `approve_destination_change` | `payeeproof-buyer` wallet |
| Payer | `execute_payment` | Anyone holding the token |
| Supplier | The ML-DSA-65 message for a new payout address | The supplier's own key |

- **`PLATFORM_SECRET_KEY` has to be the admin wallet's key** to use the live
  contracts. A freshly generated key gets error 3. Ask Backend A for
  it privately, and never commit it.
- **When the demo's smart account exists,** the admin calls
  `set_approver(admin, <smart account C... address>)` once. Until then approvals
  from the passkey fail with error 3.

### 1.4 New error codes

Already in `CONTRACT_ERRORS`.

| Code | Name | Meaning |
|---|---|---|
| 23 | `INVALID_AMOUNT` | The amount must be above zero |
| 24 | `INVOICE_MISMATCH` | The details don't match the recorded invoice, or the verdict is for another invoice |
| 25 | `TOKEN_NOT_ALLOWED` | This token isn't the one set for the invoice's currency |
| 26 | `TRANSFER_FAILED` | The payer has too little money, or the payer or supplier has no trustline |

### 1.5 Deploy and seed scripts

| Command | What it does |
|---|---|
| `pnpm chain:deploy` | Deploys and connects the contracts. Does nothing if they are already live |
| `pnpm chain:deploy --fresh` | Deploys a new, empty set and points `testnet.json` to it |
| `pnpm chain:seed` | Prepares the wallets, test USDC, Northwind, its policy and `.env` |

All of them are safe to run again. They need the Stellar CLI and `jq`, and deploying
also needs Rust. A fresh deploy and seed takes about 5 minutes.

**Working with the team's contracts:** you don't need to run anything. Ask Backend A
privately for these `.env` values: `PLATFORM_SECRET_KEY`, `DEMO_SUPPLIER_SEED`,
`DEMO_NEW_DESTINATION`, `DEMO_ATTACKER_DESTINATION`, `CONFIDENTIAL_AUDITOR_SECRET`.

**In `demo.sh`,** a judge has none of our keys, so they need their own set. Replace the
`bootstrap-keys` step and the two chain steps with:

```bash
FRESH=
stellar keys address payeeproof-admin >/dev/null 2>&1 || FRESH=--fresh
bash backend/contracts/scripts/deploy_all.sh $FRESH
bash backend/contracts/scripts/seed.sh
```

**For the demo:**

- **Move the supplier to `DEMO_NEW_DESTINATION`** in step 7. That wallet can already
  receive USDC. Any other `G...` address needs a trustline first, or the payment
  fails with error 26.
- **To run the demo again,** use `--fresh` and then seed, or use new invoice
  numbers. An invoice can be paid only once.
- **When the buyer's smart account is created,** the admin also has to give it test
  USDC: `mint(<smart account>, <amount>)` on the USDC contract.

### 1.6 Proving an invoice fits its purchase order (B10)

The circuit takes different inputs from the plan. The commitment is now an output,
and the proof is tied to one invoice, so it can't be copied to another.

| Input | Private? | Value |
|---|---|---|
| `amount` | yes | the invoice amount, 7 decimals |
| `blinding` | yes | a random field below 2^253. Keep it: it opens the commitment later |
| `invoice_hi` | no | first 16 bytes of the invoice hash |
| `invoice_lo` | no | last 16 bytes of the invoice hash |
| `po_min`, `po_max` | no | the purchase order's range, 7 decimals |

- **Files:** `backend/contracts/circuits/artifacts/po_range.json` is the circuit and
  `backend/contracts/circuits/vks/po_range.vk.bin` is its key.
- **Options:** `generateProof(witness, { keccak: true })` with `@aztec/bb.js` 0.87.0.
- **The commitment** is `returnValue` from `noir.execute`, and the last public input.
  To open it later: `poseidon2Hash([amount, blinding, invoice_hi, invoice_lo])`.
- **Public inputs** go to the chain in this order, 32 bytes each: `invoice_hi`,
  `invoice_lo`, `po_min`, `po_max`, commitment.
- **Check it on-chain** with `verify_proof(proof, public_inputs)` on `po_range_verifier`.
  A simulation is enough. It returns nothing if the proof is valid and error 19 if not.
- **Check the public inputs yourself.** The contract only says the proof matches them.
  Make sure they hold your invoice's hash and your purchase order's range.
- **What it hides:** the proof doesn't show the amount, but `submit_invoice` stores it
  publicly. Don't call an amount private if that invoice is also in `invoice_registry`.

### 1.7 Exchange rates (`GET /rates`)

`oracle_adapter` reads Reflector's live testnet feed. It answers in US dollars and
counts 1 USDC as 1 dollar.

| Call | Returns |
|---|---|
| `price_of(currency)` | `(price, decimals, timestamp)`, for example `(106769963046915, 14, ...)` for EUR |
| `to_usdc_minor(currency, amount_minor)` | the amount in USDC, rounded down. Both amounts have 7 decimals |

- **Currencies:** EUR, GBP, CHF, CAD, MXN, ARS, BRL, THB and XAU.
- **Error 20** means there is no price, or it is more than 15 minutes old.

### 1.8 Treasury (`/treasury`)

`treasury_adapter` lends idle money to the Blend pool and takes it back. Each call now
names the asset, because the pool has several.

| Call | Who signs | Returns |
|---|---|---|
| `supply(from, asset, amount)` | `from` | nothing |
| `withdraw(to, asset, amount)` | `to` | what was really paid out |
| `balance(owner, asset)` | nobody, it's a read | the position now, with interest: use it for `blendPosition` |

- **Use `external.blend_xlm` as the asset for the demo.** Test XLM is free. The pool
  doesn't accept our test USDC or Circle's, only `external.blend_usdc`, which comes
  from the faucet on testnet.blend.capital.
- **To take out everything,** ask for more than there is, for example 10^18.
- **Error 26** means Blend refused: too little money, or not one of the pool's assets.

### 1.9 Payments with hidden amounts (B11, and `mode: 'confidential'`)

These go through their own contract, `confidential_settlement`, instead of `settlement`.
What it hides and what it doesn't is in
[`confidential.md`](../backend/contracts/deployments/confidential.md). Use that text in the UI.

```
execute_confidential_payment(payer, payment_ref, supplier_id, data)   the payer signs
is_paid(payer, payment_ref)                                           a read
```

- **Don't call `submit_invoice` or `evaluate` for these invoices.** Both make the amount
  public. An invoice that is already submitted is refused with error 10.
- **So your API has to check the amount** against the purchase order and the limit
  before paying. The contract can't see it.
- **`payment_ref`** is `sha256(invoice_hash + 32 random bytes)`. Save the random bytes
  with the invoice. Don't use the invoice hash alone: people could try amounts until
  the hash matches.
- **`data`** is `encodeTransferData(witness, proof)` from the SDK. Make the proof for the
  supplier's current registered address, or you get error 26.
- **Both sides need a confidential account first**, the supplier at its registered
  address. After an address change, the new address needs one too.
- **Use normal `G...` wallets.** The SDK makes an account's secret from a repeatable
  signature, and a passkey signs differently each time.
- **Error 11** means this payer already paid that reference.
- **Check the `payer`** when you read `confidential_payment` events or call `is_paid`.
  Anyone can send the supplier a tiny payment under your reference, so only one from your
  buyer counts.

The SDK snippet in your B11.3 has the wrong arguments. This is what worked:

```ts
import * as ct from 'stellar-confidential-token-sdk';
import { loadCircuit } from 'stellar-confidential-token-sdk/proving/artifacts';

// Keys. `keypair` is the buyer's or the supplier's wallet, `token` is confidential_token.
const account = keypair.publicKey();
const signature = keypair.sign(Buffer.from(ct.skSigningPayload(token, account)));
const { sk, addrF } = ct.deriveSk(signature, token, account);
const keys = ct.deriveKeys(sk, addrF);

// Once per account
const reg = ct.buildRegisterWitness(keys, account);
const { proof } = await new ct.CircuitProver(loadCircuit('register')).prove(reg.inputs);
await ct.submitRegister(client, signer, account, 0, reg, proof); // 0 is our auditor

// The buyer puts USDC in. Without the merge it can't be spent.
await ct.submitDeposit(client, signer, account, account, amount);
await ct.submitMerge(client, signer, account);

// Pay. `engine` is the buyer's StateEngine, after engine.sync().
const { v, r } = await engine.spendableForProof();
const auditor = await client.auditorKey(0);
const { viewingPublicKey } = await client.confidentialBalance(supplierAddress);
const w = ct.buildTransferWitness({
  keys, v, r, amount, pvkB: viewingPublicKey, kAudR: auditor, kAudS: auditor,
});
const paid = await new ct.CircuitProver(loadCircuit('transfer')).prove(w.inputs);
const data = ct.encodeTransferData(w, paid.proof);
// client.invoke(confidential_settlement, 'execute_confidential_payment',
//   [payer, payment_ref, supplier_id, data], signer)

// The auditor opens an amount. `event` is a transfer from ct.fetchEvents(...).
ct.auditTransfer(BigInt('0x' + process.env.CONFIDENTIAL_AUDITOR_SECRET), event).amount;
```

- **Pin the SDK** to commit `aad17069714713bcb36fa376d0f2a87743e8e2a7`.
- **It uses `@stellar/stellar-sdk` 14** and the API uses 17. Pass strings and raw values
  between them, not objects.
- **Each proof takes 5 to 10 seconds** on a laptop. Making one in a request is fine, but
  show a spinner.
- **Give `StateEngine` a `fromLedger` before the account was opened,** and save its state
  with the SDK's JSON store. It rebuilds balances from events and stops with
  `StateDivergedError` if one is missing. Testnet deletes events after about 7 days.
- **Retry when testnet answers `preflight queue full`.** The server is just busy.

---

## 2. Every change, and why

| # | Original plan | What we did | Why |
|---|---|---|---|
| 1 | Any address could approve a payout change | A separate approver role, set by the admin | A thief could have approved their own change |
| 2 | Shortened event names such as `dst_req` | Full names, as in `00-CONTRACT.md` 9.5 | The two docs disagreed |
| 3 | Unclear how addresses and currencies are hashed | Both use their XDR form | Rust and TypeScript must produce the same bytes |
| 4 | `get_nonce` ignored pending requests | It counts them | An old, replaced signature could have been used again |
| 5 | A change could be approved after a suspension | Approval is refused | Suspending a supplier should stop everything |
| 6 | Anyone could submit an invoice | Admin only | See 1.1 |
| 7 | The policy trusted the amount it was given | It compares every value with the recorded invoice | Claiming $1 would have approved a $50,000 invoice |
| 8 | The verdict ID included the clock | It doesn't | Every real `evaluate` failed, because Stellar fixes the storage keys at simulation |
| 9 | Short refusal reasons such as `benemis` | Full error names | They match our error codes |
| 10 | A verdict could last forever | 24 hours at most | An old approval is a risk |
| 11 | Every refused payment said `BENEFICIARY_MISMATCH` | The real reason | The old message was misleading |
| 12 | The payer chose any token | The admin sets one token per currency | An invoice could have been closed with a worthless token |
| 13 | `payment_blocked` was sent by settlement | `payment_policy` sends it when it refuses | Stellar throws away events from failed transactions |
| 14 | Only supplier changes made a verdict stale | Policy changes do too | Lowering a limit should cancel old approvals |
| 15 | `execute_confidential_payment` always returned OK | It pays, and it refuses if anything is wrong | It reported success without checking or paying anything |
| 16 | Demo cooldown of 1 hour | 0 for the demo supplier | The demo changes an address and pays it minutes later. The rule still exists and is tested |
| 17 | Rust 1.91 | Rust 1.96.0 | Stellar CLI 30 refuses 1.91 |
| 18 | `seed.sh` saved the supplier's key only if `.env` didn't mention it | It always saves it, before registering | `.env.example` mentions it, so the key would have been lost |
| 19 | `seed.sh` registered "Northwind Components" | "Northwind Components Ltd", as in the app | A different name gives a different supplier ID |
| 20 | `deploy_all.sh` saved each address as it went | It saves all of them at the end | A failed run could leave contracts that weren't connected |
| 21 | The circuit's proof fitted any invoice | The invoice hash is part of the commitment | Someone could reuse one proof for another invoice |
| 22 | The circuit called `Poseidon2::hash` | The same hash, built from the public permutation | It's private in the pinned `nargo`, so the plan's circuit doesn't compile |
| 23 | `ultrahonk_soroban_verifier` 0.1.0 | 0.1.1 | 0.1.0 was withdrawn for a security bug: it could accept some proofs without fully checking them |
| 24 | `po_range_verifier` had an admin who could change its key | The key is part of the code, and there is no admin | A changed key could make forged proofs pass |
| 25 | `sep-40-oracle` crate | A small interface of our own with the same calls | The crate needs an older Soroban SDK |
| 26 | `oracle_adapter` stored an admin it never used | No admin, and it can only be deployed on a feed in US dollars | Nobody can switch the feed, and another base currency would give wrong amounts without an error |
| 27 | `treasury_adapter` worked with one fixed asset | The asset is part of each call | Blend's faucet only serves its own site, so we demo with XLM and can use USDC later without redeploying |
| 28 | `withdraw` returned nothing | It returns the amount paid out | Blend pays less than you ask for if you don't have enough, and reports success |
| 29 | No way to read the position | `balance(owner, asset)` | `GET /treasury` needs it |
| 30 | Confidential payments in `settlement` | Their own contract, `confidential_settlement` | `settlement` needs a submitted invoice, and that makes the amount public. The live `settlement` also didn't have to be replaced |
| 31 | The caller named the confidential token | It is fixed when the contract is deployed | A payment could have been recorded as paid with a worthless token |
| 32 | Contracts in `contracts/` | Rust code in `backend/contracts/`. Addresses are in `backend/contracts/deployments/` | Team decision |

---

## 3. USDC: ours now, Circle's at the end

We pay with **our own test USDC** while building. Circle's faucet reportedly gives
20 USDC every 2 hours per address, which can't pay a $5,000 invoice.

The buyer wallet holds 95,000 of it, and the admin can issue more. It is a normal Stellar asset with code `USDC` and 7 decimals, issued by the
`payeeproof-admin` wallet. It has no value and is **not** Circle's USDC, so say so
in the UI and README while we use it.

| In `testnet.json` | Meaning |
|---|---|
| `external.usdc_sac`, `external.usdc_issuer` | The USDC we pay with **now**. Always read these |
| `external.circle_usdc_sac`, `external.circle_usdc_issuer` | Circle's, for the switch |

**To receive USDC,** a `G...` wallet needs a trustline to the issuer first. Smart
accounts (`C...`) don't.

**To switch to Circle's:**

1. Add a Circle USDC trustline to the supplier wallet, and to the payer if it is a
   `G...` wallet.
2. Get USDC for the payer from [faucet.circle.com](https://faucet.circle.com).
3. The admin calls `set_token(admin, USDC, <circle_usdc_sac>)` on `settlement`.
4. Copy the Circle values into `usdc_sac` and `usdc_issuer` in `testnet.json`, and
   check `USDC_SAC_ID` in `.env`.
5. **Use a small invoice,** about $10, unless we have collected more from the
   faucet. The demo PDFs would need the smaller amount too.

No contract needs redeploying, and no code changes if it reads the address from
`testnet.json`.

---

## 4. What changed in the API on 29 December

Both backends are in `backend/`, the web app is in `frontend/`. These are the
changes to the services since Backend B finished them.

| What | Before | Now |
|---|---|---|
| Who pays | The admin's key signed payments | The buyer's wallet (`BUYER_SECRET_KEY`) approves and pays. The admin only registers suppliers and records invoices |
| `POST /invoices/:id/pay` with `mode: 'confidential'` | Paid in public | 409 `CONFIDENTIAL_UNAVAILABLE`, nothing is paid |
| Copies of a paid invoice | Payable once the supplier moved to the copy's address | Blocked with `DUPLICATE_INVOICE`, and refused again when approving and paying |
| Approving an invoice with a warning | Went through | Needs `confirmText: "APPROVE"`, otherwise 409 `CONFIRMATION_REQUIRED` |
| Suspending a supplier | Only in our database | On-chain, with `/suppliers/:id/reactivate` to undo it. Both screen the supplier's unpaid invoices again |
| `POST /suppliers`, `/suppliers/:id/keys` | Database only, or 501 | Register on-chain, with a payment policy |
| `/treasury`, `/rates`, `/verdicts/:id` | 501 | Live. The treasury lends XLM, because Blend's pool doesn't take our USDC |
| `/treasury/cctp/:hash` | Asked about one chain | Asks about seven, since a hash doesn't say where it is from |
| Reading PDFs without an AI key | Worker refused to start | Reads the PDF's text, with confidence capped at 0.6 |
| Scans without Tesseract installed | Reading failed | The vision model reads the page. If it misreads the address, the checksum shows it and the invoice is blocked. `extraction.engine` can now be `vision` |
| Supplier's `lastChangeAt` | Also moved when a supplier was reactivated | Only when the payout address moved. The paid supplier check uses the same date |
| New routes | | `GET /demo`, `POST /demo/reset`, `GET /demo/samples/:fileName`, `POST /agent/demo-purchase` |
| `GET /config` | | Also has `policy`, `wallets`, `mode.signer` and `mode.extraction` |

**Your `.env` needs two more keys:** `BUYER_SECRET_KEY` and `AGENT_SECRET_KEY`. Get
them from Backend A in private. Without them, approving and paying answer 503
`SIGNER_NOT_CONFIGURED`. The contracts were redeployed too, so pull
`testnet.json`.

**`LLM_API_KEY` costs money:** with it set, every uploaded invoice is one paid
request, also in `pnpm demo` and the test scripts that upload. Leave it empty for
everyday work.

---

## 5. Still open

| Question | Suggestion | Needed from |
|---|---|---|
| Does the final demo keep the $5,000 invoice, or use a small one with Circle's USDC? | Keep $5,000 with our test USDC, and show one small Circle payment as well | Everyone |
| Who holds the auditor's key in the demo? It opens every hidden amount | The API keeps it in `.env` and shows amounts only on the auditor page | Everyone |
