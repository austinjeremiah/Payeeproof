# PAYEEPROOF backend

Everything except the web app: the Soroban contracts, and the services that read
invoices, screen them and pay them.

| Folder | Package | What it is |
|---|---|---|
| [`contracts/`](contracts/README.md) | | The contracts (Rust), their live addresses, the zero-knowledge circuit and the deploy scripts |
| `api/` | `@payeeproof/api` | REST API (Fastify) |
| `worker/` | `@payeeproof/worker` | Background jobs (BullMQ): reading PDFs, screening, proving, cross-chain transfers |
| `prover/` | `@payeeproof/prover` | Makes the zero-knowledge proofs |
| `mpp/` | `@payeeproof/mpp` | Takes payments from AI agents. Separate because it needs an older Stellar SDK |
| `agent/` | `@payeeproof/agent` | An example AI agent that pays for a supplier check |
| `shared-types/` | `@payeeproof/shared-types` | Types and validation shared by the services |
| `packages/mldsa/` | `@payeeproof/mldsa` | Builds and signs payout address changes (ML-DSA-65) |
| `packages/contract-clients/` | `@payeeproof/contract-clients` | Contract addresses, types and error codes for TypeScript |
| `fixtures/` | | The demo invoices |
| `scripts/` | | `demo.sh`, which `pnpm demo` runs |

## Run it

From the repository root:

```sh
pnpm install
docker compose up -d --wait     # Postgres and Redis
pnpm -F @payeeproof/api db:migrate
pnpm dev                        # API on port 3001, and the worker
curl -s localhost:3001/api/v1/health
```

If ports 5432 or 6379 are taken, set `DB_PORT` and `REDIS_PORT` in `.env`.

## Test it

```sh
pnpm typecheck
pnpm test
cd backend/contracts && cargo test --workspace
```
