# Payments with hidden amounts

The buyer moves USDC into a confidential token, pays the supplier inside it, and the
supplier takes USDC out. The payment is on the public ledger, but its amount is
encrypted. An auditor holds a key that opens every amount.

Addresses are in [`testnet.json`](testnet.json), transactions in [`txs.md`](txs.md).

| Contract | Whose code | What it does |
|---|---|---|
| `confidential_token` | OpenZeppelin | Holds the USDC, one to one, and keeps every balance encrypted |
| `confidential_verifier` | OpenZeppelin | Checks the zero-knowledge proof that comes with each payment |
| `confidential_auditor` | OpenZeppelin | Holds the auditor's public key. The token encrypts every amount to it |
| `confidential_settlement` | Ours | Sends the payment to the supplier's registered address, once per payment |

OpenZeppelin's code is `stellar-contracts` v0.8.0 (`ddc327e`). We changed one
dependency: `ultrahonk_soroban_verifier` is 0.1.1, because 0.1.0 was withdrawn for a
security bug. `backend/contracts/scripts/build_confidential.sh` rebuilds it from source.

## What our contract checks

- The buyer signed the payment.
- The supplier is registered and not suspended, and any waiting time after an address
  change is over.
- **The money goes to the supplier's registered address.** The caller can't choose
  another one, and a proof made for another address is refused.
- The same buyer never pays the same reference twice.
- The invoice isn't in `invoice_registry`, where its amount would be public.

It **can't** check the amount against the invoice or a limit, because it can't see it.
The app does that before paying, and the auditor can check it afterwards.

## What is hidden, and what isn't

- **Hidden:** the amount of a payment, and balances inside the token.
- **Public:** who paid whom and when. Our pitch is "private amounts, public
  counterparties".
- **Public:** the amounts that go into and out of the token. If the supplier takes out
  exactly what it was just paid, anyone can guess the payment.
- **Not claimed:** the proof system in this release is the non-ZK UltraHonk variant, so
  we do not claim witness-hiding.
- **Not audited:** the TypeScript SDK has not been audited and lists known gaps. It
  doesn't check on-chain that the circuit keys are the right ones. Testnet only.

## Tried on testnet, 28 and 29 December 2026

The buyer moved USDC in and paid Northwind 5,000 of it.

| Check | Result |
|---|---|
| The supplier reads its balance | 5,000 USDC |
| The auditor opens the payment | 5,000 USDC |
| Another auditor key tries the same | opens nothing |
| Search the payment's transaction, results and events for the amount | not found. The same search finds it in the public deposit |
| The supplier takes the money out | 5,000 USDC arrived |
| A proof made for the attacker's key | refused, error 26 |
| A proof with one byte changed | refused, error 26 |
| The same payment again | refused, error 11 |
| A stranger sends an empty payment under the buyer's reference | it goes through, but only as the stranger's. The buyer's reference stays unpaid and the real payment works |
| An unknown supplier | refused, error 4 |
| A payer without a confidential account | refused, error 26 |
