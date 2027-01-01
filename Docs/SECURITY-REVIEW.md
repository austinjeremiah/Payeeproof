# Security review, 1 January 2027

An internal review by the PAYEEPROOF team, not an independent audit. Get one before
using this with real money.

**Result:** we found no way to send a payment to an address the supplier did not sign
for. We found 3 medium and 5 low issues. None needs the testnet contracts to be redeployed; all
mediums will be fixed before mainnet. See the [fix plan](#fix-plan).

**What was reviewed:** every line of our eight contracts in
[`backend/contracts`](../backend/contracts). Not reviewed: OpenZeppelin's confidential
token, the UltraHonk verifier library, Blend, Reflector and CCTP.

## What holds

| Attack | What stops it |
|---|---|
| Send an invoice with a swapped address | `payment_policy` refuses it, and `settlement` compares the address with the registry again before paying |
| Change a supplier's address without the supplier | The contract verifies ML-DSA-65 over the supplier, the new address and a counter. The admin can't skip this |
| Use an old signature again | The counter must be exactly the next one, and a pending request uses it up |
| Approve, then change the supplier before payment | The approval stores a hash of the supplier and policy. `settlement` refuses with `VERDICT_STALE` |
| Approve $1, pay $50,000 | The policy judges the recorded invoice, and that is what gets paid |
| Pay the same recorded invoice twice | It is marked paid before the money moves. If the transfer fails, both are undone |
| Close an invoice with a worthless token | Each currency has one accepted token |
| Spend from someone else's wallet | `settlement` needs the payer's own signature |
| Overflow an amount | `overflow-checks` is on in release builds, and amounts must be above zero |

## Medium: fix before mainnet

**1. An approval does not name the address it approves.**
`approve_destination_change` takes only the supplier. If someone holding the supplier's
key replaces the pending request just before the buyer's approval lands, the buyer
approves an address they never saw. It needs the supplier's signing key, so a fake
email can't do it. *Fix:* pass the expected address and counter, and refuse if they differ.
*Until then:* set a cooldown, so a changed address can't be paid at once. The demo sets it to 0.

**2. A signature is not tied to one contract or to mainnet.**
The signed message has a network number, fixed to testnet, but no contract address. A
second registry with the same supplier key and counter accepts the same signature.
The buyer still has to approve. *Fix:* sign the contract address and the real network ID.

**3. The admin key can't be replaced.**
One key registers suppliers, records invoices, sets limits and names tokens. It can't
redirect an existing supplier, but there is no function to change it if it is lost or
stolen. *Fix:* use a multisig account, and add a two-step admin handover.

## Low

- **A pending address change survives a suspension.** After the supplier is
  reactivated, the old request can still be approved. Suspending should cancel it.
- **A supplier can't replace a lost signing key.** They have to be registered again under
  a new ID.
- **Duplicates are only caught on-chain when every field matches.** The app catches a
  repeat with a different address or date, because the contract doesn't store the
  invoice number.
- **Limits are per payment.** There is no daily or monthly total.
- **`set_policy` accepts zero or negative limits.** That only blocks payments.

## Outside the contracts

- **The API has no login or rate limit.** When the server holds signing keys, anyone who
  can reach it can use them. This is fine for testnet coins, and the first thing to fix
  for real use.
- **Some libraries have published advisories.** On 1 January 2027 the public databases
  listed 4 of 245 Rust crates, and 34 high and no critical reports for the Node packages.
  Most come through other packages, such as `axios` inside an older Stellar SDK. We did
  not check whether each one can be reached.

## Fix plan

We will fix these in the mainnet version of the contracts. They are not in the testnet
contracts yet, because new contracts get new IDs and the on-chain proof in the README
points to the current ones.

| Order | Change | Where |
|---|---|---|
| 1 | The approval names the address and counter, and fails if they differ | `supplier_registry` |
| 2 | The supplier signs the contract address and the real network ID | `supplier_registry`, `packages/mldsa` |
| 3 | Multisig admin, with a two-step handover | every contract with an admin |
| 4 | Suspending a supplier cancels the pending change, and a lost signing key can be replaced | `supplier_registry` |
| 5 | The invoice number is stored on-chain, to catch duplicates there | `invoice_registry` |
| 6 | Daily or monthly limits, and no zero or negative limits | `payment_policy` |
| 7 | Login, rate limit and library updates | API |

## How it was checked

Reading all contract code, running the 73 contract tests, and writing three extra tests
that confirmed issues 1 and 2 and the first low issue. Crates were looked up in
[OSV](https://osv.dev), and Node packages with `pnpm audit --prod`.
