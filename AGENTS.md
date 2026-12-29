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
- Chain reads go through `simulateTransaction`: no fee, and a failing
  simulation carrying `Error(Contract, #N)` is how an on-chain refusal is
  observed, because an `Err` return rolls back its own events.
- All amounts are integer minor units at 7 decimals. `$5,000.00` is
  `50000000000`. They cross the wire as decimal strings.
