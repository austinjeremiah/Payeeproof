# Backend B — services & intelligence

Everything Backend B owns lives in this folder. Nothing outside it is ours to
write.

| Package | Name | What it is |
|---|---|---|
| `api/` | `@payeeproof/api` | Fastify REST API — every route in 00-CONTRACT §10 |
| `worker/` | `@payeeproof/worker` | BullMQ workers: extraction, screening, proving, CCTP |
| `prover/` | `@payeeproof/prover` | UltraHonk proof generation |
| `shared-types/` | `@payeeproof/shared-types` | zod schemas + TS types. We publish, Frontend consumes. Append-only. |

## Layout note for the rest of the team

`Docs/00-CONTRACT.md` §3 puts these under `services/` and `packages/shared-types`.
They now live under `backend-b/` instead, so Backend B works inside exactly one
folder. **Nothing else changed:** every package keeps its `@payeeproof/*` name,
so imports and `pnpm -F @payeeproof/api …` commands are identical. Only
`pnpm-workspace.yaml` needed updating.

Backend A's `contracts/`, `packages/mldsa` and `packages/contract-clients`, and
Frontend's `apps/web`, are untouched and stay where §3 puts them.

## Run it

```bash
docker compose up -d --wait          # Postgres + Redis (from the repo root)
pnpm -F @payeeproof/api dev          # API on :3001
curl -s localhost:3001/api/v1/health | jq
```

If ports 5432/6379 are already taken on your machine, set `DB_PORT` and
`REDIS_PORT` in `.env` — `docker-compose.yml` reads them.

## Phase status

- **B0** toolchain + infra — done
- **B1** Fastify skeleton, `/health`, `/config` — done
- **B2** every route with fixtures (unblocks Frontend) — next
- B3 Prisma schema · B4 ML-DSA signing · B5 extraction · B6 fraud engine ·
  B7 the block · B8 passkey auth · B9 agent payments · B10 prover ·
  B11 confidential · B12 CCTP · B13 recon + audit · B14 demo + README
