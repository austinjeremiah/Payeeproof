# AGENTS.md

Machine-readable "how to run" for PAYEEPROOF. Humans: see [README.md](README.md).

## Run

```bash
pnpm demo
```

Installs, starts Postgres + Redis, migrates, seeds, renders the demo invoices,
starts the API on :3001, the worker, and the web app on :3000 (or the next free
port, printed at the end). Needs Node 22.12+, pnpm 9, Docker, Python 3.11+.

The web app alone, on sample data, without Docker or keys:

```bash
pnpm install && cp frontend/.env.example frontend/.env.local
pnpm -F @payeeproof/web dev      # http://localhost:3000
```

No keys are needed to upload and screen. Approving, paying and changing suppliers
needs the signing keys that `pnpm chain:seed` writes to `.env`; without them those
routes answer 503 `SIGNER_NOT_CONFIGURED`.

## Health

```bash
curl -s localhost:3001/api/v1/health | jq
curl -s localhost:3001/api/v1/config | jq .contracts
```

`/health` reports chain, database and Redis separately and answers `degraded`
rather than hanging when a dependency is down.

## Show autopilot

Grant the mandate, then upload. Nobody clicks anything after that.

```bash
SID=$(curl -s localhost:3001/api/v1/suppliers | jq -r .data.items[0].supplierId)
curl -s -X POST localhost:3001/api/v1/suppliers/$SID/autopilot \
  -H 'content-type: application/json' \
  -d '{"enabled":true,"maxAmountMinor":"100000000000","allowedCurrencies":["USDC"]}' | jq -r .data.summary
```

A clean invoice then goes `VERIFIED → APPROVED → SETTLED` on its own; the
tampered copy stops at `BLOCKED`. `GET /invoices/:id` carries `autopilot`
with the outcome and the reason in plain English.

Autopilot pays only when all three gates agree, and each can only narrow
what the ones before allowed:

```
pay  ⟺  mandate_allows  ∧  rules_allow  ∧  agent_does_not_veto
```

`backend/api/src/services/decision.ts` holds that algebra and nothing else.
Its test sweeps every combination and asserts the agent can never cause a
payment that would not have happened without it.

## The full demo, by email

Four invoices, emailed to the watched inbox in order. Nobody clicks anything
after the mail is sent.

```bash
pnpm -F @payeeproof/api setup:suppliers   # bind each supplier to its address and currency
pnpm -F @payeeproof/api demo:float        # 12.00 USDC on Stellar, 0 EURC
pnpm -F @payeeproof/api demo:scenes       # writes the four PDFs
```

| # | Invoice | What it forces the agent to do |
|---|---|---|
| 1 | 5.00 USDC | read it, check the registry, clear three gates, pay, sweep |
| 2 | 5.00 USDC, payout address swapped | refuse: `BENEFICIARY_MISMATCH` |
| 3 | 4.60 EURC | buy euros it does not hold, atomically, then settle |
| 4 | 3.00 USDC | the Stellar float is spent, so fetch dollars from Ethereum first |

`demo:float` sets the buyer's Stellar balance. The platform account issues both
assets, so it mints or retires to hit the figure and `TARGET=5000` puts it
back. The float matters because scene 4 is only honest if the dollars really
are somewhere else.

`setup:suppliers` writes two facts that authorise nothing: the address each
supplier invoices from, and the currency it settles in. The first lets the
mailbox say whether a DKIM-verified sender is the one on file. The second is a
check, not an instruction — the settlement contract moves the invoice's own
amount of the token it is given, so an invoice denominated in anything but the
registered currency is held for a person rather than converted behind their
back.

## The CCTP round trip

```bash
pnpm -F @payeeproof/api demo:cctp                       # Ethereum Sepolia, fast: ~30s
SOURCE=base-sepolia pnpm -F @payeeproof/api demo:cctp   # or from Base Sepolia
SPEED=standard pnpm -F @payeeproof/api demo:cctp        # free, waits for finality
```

Burns USDC on an EVM testnet, waits for Circle's attestation, mints it on
Stellar through the forwarder, and asserts the buyer's balance moved by the
amount burned.

The **source** chain is whichever testnet is easiest to fund; the
**destination** is always Stellar, because arriving on Stellar is the point.
`fetchAttestation` already asks Circle about every source domain, so nothing
downstream needs to know which was used.

`fast` is attested in about thirty seconds and costs 1 basis point, read from
Circle's fee API rather than hard-coded; `standard` is free but waits for the
source chain's finality — two epochs from Ethereum, about fifteen minutes.

What arrives is **Circle's** USDC, a different asset from the test USDC the
rest of the demo pays invoices in, so the buyer needs a trustline to Circle's
issuer first. `POST /treasury/cctp/trustline` adds it and the script calls it;
without one the mint fails as `Error(Contract, #13)`, the Stellar Asset
Contract's TrustlineMissing, raised three contracts below the call and
nowhere near a message about trustlines. The burn route checks for it before
burning, since USDC burned for an account that cannot be credited sits
unminted.

Needs `EVM_PRIVATE_KEY` in `.env`, funded with ETH for gas and USDC to burn.
One key is the same address on every EVM chain, so fund whichever you pick.

## Show the fraud block

```bash
pnpm -F @payeeproof/api demo:block
```

Uploads two new invoices, identical except for the payout address, and
asserts the first is `VERIFIED` and the second `BLOCKED` with
`BENEFICIARY_MISMATCH`. Exits non-zero if not.

## Every route

```bash
pnpm -F @payeeproof/api smoke
```

Curls every route in the API contract (start the API with `USE_FIXTURES=true`) and asserts none 404 and every success
carries the response envelope.

## Tests

```bash
pnpm test          # whole workspace
pnpm typecheck     # whole workspace
```

## Where things are

| Thing | Path |
|---|---|
| Contract IDs | `backend/contracts/deployments/testnet.json` |
| Chain transaction log | `backend/contracts/deployments/txs.md` |
| Service transaction log | `backend/TXS.md` |
| Frozen API/ABI contract | `Docs/00-CONTRACT.md` |
| API source | `backend/api/src` |
| Worker source | `backend/worker/src` |
| Web app | `frontend/src` (its API types: `frontend/src/types/api.ts`) |
| Demo invoices | `backend/fixtures/invoices/` |

## API shape

Base `http://localhost:3001/api/v1`. Every response is

```ts
{ ok: true,  data: T,  meta: { requestId, tookMs } }
{ ok: false, error: { code, message, details? }, meta: { requestId } }
```

Validation failures return HTTP 422 with `error.details` as a zod flatten.
A refusal by a contract returns 409 with the contract's reason as the code.

Key routes:

```
GET  /health                                  service + chain status
GET  /config                                  contract IDs, network, feature flags
POST /invoices                   multipart    upload; returns UPLOADED + jobId
GET  /invoices/:id                            status, extraction, findings
POST /invoices/:id/screen                     re-run screening, returns findings
POST /invoices/:id/approve                    store the policy's decision on-chain
POST /invoices/:id/pay                        pay from the buyer's wallet
POST /suppliers/:id/destination-change        ML-DSA-65 signed payout change
POST /suppliers/:id/suspend, /reactivate      stop or allow payments on-chain
GET  /treasury                                balances and the Blend position
GET  /suppliers/:id/autopilot                 the mandate, and what it decided
POST /suppliers/:id/autopilot                 grant or revoke it
POST /copilot/ask                             ask about the records; read-only tools
POST /treasury/cctp/burn                      burn USDC on an EVM testnet for a Stellar account
POST /treasury/cctp/trustline                 let the buyer hold Circle's USDC
POST /demo/reset                              fresh invoices for the guided demo
GET  /reconciliation                          document vs registry vs ledger
GET  /audit                                   verifiable trail with tx hashes
GET  /stream                     SSE          pipeline events
GET  /agent/supplier-verification/:id  402    paid attestation
```

## Flags

| Variable | Effect |
|---|---|
| `USE_FIXTURES=true` | every route answers from typed fixtures; no database needed |
| `MOCK_CHAIN=true` | skip Soroban RPC; `/health` reports the chain as mocked |
| `DB_PORT`, `REDIS_PORT` | override host ports when 5432/6379 are taken |

## Notes for automated review

- With **no `LLM_API_KEY`**, fields are read from the PDF's text with fixed rules
  and confidence is capped at 0.6. With a key, a vision model reads the page too,
  and the text still decides the spelling of the payout address.
- Without a key the risk analyst cannot run, so **autopilot holds every invoice
  and pays none**, and `/copilot/ask` answers 503 `LLM_NOT_CONFIGURED`. An
  unreachable model is never read as permission to pay.
- The risk analyst picks from a closed set of named concerns rather than writing
  free text, and each one that is arithmetic is checked against the numbers
  before it counts. Given a 5,000 invoice from a supplier averaging 5,000 the
  model raised `AMOUNT_FAR_ABOVE_HISTORY`, citing "5,000.00 against an average
  of 5,000.00" — a claim its own evidence refutes. Concerns that fail the check
  are dropped and logged.
- Chain reads go through `simulateTransaction`: no fee, and a failing
  simulation carrying `Error(Contract, #N)` is how an on-chain refusal is
  observed, because an `Err` return rolls back its own events.
- All amounts are integer minor units at 7 decimals. `$5,000.00` is
  `50000000000`. They cross the wire as decimal strings.
