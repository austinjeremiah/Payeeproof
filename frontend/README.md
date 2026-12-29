# PAYEEPROOF web

Landing page (`/`) and app (`/overview`, `/suppliers`, `/invoices`, `/approvals`, `/treasury`, `/agent`, `/reconciliation`, `/audit`). Next.js 15, React 19, TypeScript.

## Run with the mock API

Needs Node 22.12 or newer and pnpm. No backend needed.

```bash
pnpm install                 # at the repo root
cd frontend
cp .env.example .env.local   # skip if .env.local exists
pnpm dev                     # http://localhost:3000
```

`pnpm build && pnpm start` runs the production build. `pnpm typecheck` and `pnpm test` check it.

## Run with the live backend

Start the API, then set these in `.env.local` and restart (`NEXT_PUBLIC_*` values are fixed at build time):

```bash
NEXT_PUBLIC_API_MOCK=false
NEXT_PUBLIC_API_URL=http://localhost:3001
NEXT_PUBLIC_WALLET_MODE=demo
```

In this mode the server signs with the buyer's demo key, a testnet account. The connected address is `wallets.buyer` from `GET /config`, and the app says "demo key" wherever it would say "passkey" (`src/hooks/signer.ts`). **Run demo** takes its supplier, invoice number and PDFs from `GET /demo`.

`NEXT_PUBLIC_WALLET_MODE=passkey` uses a real passkey smart account. It needs a backend with `/prepare` routes, and `NEXT_PUBLIC_RELAYER_URL` to create a new wallet.

## Placeholder data

All of it is in `data/*.json`: suppliers, invoices, findings, extractions, verdicts, audit trail, treasury, agent catalogue, wallet, demo script and landing copy. Edit the files and reload. Timestamps shift so the data always looks recent (`data/meta.json` holds the reference time). Changes you make in the app last until the tab closes; **Run demo > Reset demo** starts the story again.

`NEXT_PUBLIC_MOCK_SCENARIO` picks `default`, `demo-start` or `empty`.

## Layout

| Path | What is there |
|---|---|
| `data/` | placeholder data |
| `src/app` | routes |
| `src/screens` | one file per screen |
| `src/components` | `ui` (shared parts), `landing`, and one folder per feature |
| `src/hooks` | every API read (`queries.ts`) and write (`mutations.ts`) |
| `src/lib/api.ts` | the only `fetch` wrapper |
| `src/lib/wallet.ts` | demo and passkey signing |
| `src/types/api.ts` | wire types (the backend has its own in `backend/shared-types`) |
| `src/mocks` | mock backend; loaded only when mock mode is on |

## What the frontend expects from the backend

Shapes are in `src/types/api.ts`. The parts that are easy to miss:

- **Missing routes** answer 404 with code `NOT_FOUND`; missing things use their own code (`INVOICE_NOT_FOUND`). When `/config` says `mode.signer` is `passkey`, approve, pay and approve-destination-change first call `POST <path>/prepare`. With `platform` the server signs, so the app posts straight to `<path>`.
- **Treasury** lends `lendCurrency` (XLM on testnet, because Blend's pool does not take the test USDC). Invoices are paid from the USDC balance.
- **Audit entries** drive the treasury activity, agent payments and change history lists. `treasury_*` and `agent_payment` need `amountMinor` and `currency`; `destination_change_*` needs the change and its `supplierId`.

Not built: deleting or closing a fraudulent invoice (it stays blocked), proving in the browser (the backend proves), and private payments. Their contracts are deployed, but the live app does not offer them yet. Live updates use polling, not `/stream`.
