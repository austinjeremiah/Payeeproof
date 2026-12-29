# PAYEEPROOF — BACKEND B: Services & Intelligence

**Owner: Backend B. Read `00-CONTRACT.md` first.**

> ⚠️ **Then read [`BACKEND-A-CHANGES.md`](BACKEND-A-CHANGES.md).** The contracts
> changed while they were being built, and parts of this doc are out of date. It
> affects **B4, B7, B8 and B14**. Where the two disagree, follow that file.

You own `services/api`, `services/worker`, `services/prover`,
`packages/shared-types`, the root `README.md` and `AGENTS.md`. You do not touch
`contracts/` or `apps/web/`.

Your job in one sentence: **turn a PDF into a cryptographically screened payment
decision, and be the only thing in the system that touches keys.**

You are also the **integration owner**. When A and Frontend disagree, you arbitrate
using 00-CONTRACT. And you own the submission checklist — gate X3 and X5 are yours.

Each phase ends with an **Exit check**. Do not advance until it passes. Phases
marked ⟂ are independent and can be reordered.

---

## Phase index

| Phase | Title | Gate | ⟂ | Est |
|---|---|---|---|---|
| B0 | Toolchain + infra | — | | 25m |
| B1 | Fastify skeleton, `/health`, `/config` | B1 | | 35m |
| B2 | **All routes with fixtures (unblocks Frontend)** | B2 | | 60m |
| B3 | Prisma schema + migrate + seed | B3 | | 50m |
| B4 | ML-DSA signing service | B4 | | 45m |
| B5 | Extraction pipeline (OCR + LLM) | B5 | | 80m |
| B6 | Fraud engine, all 7 codes | B6 | | 55m |
| B7 | **Screening wired to chain — the BLOCK** | B7 | | 50m |
| B8 | Smart-account auth assembly + submit | B8 | | 60m |
| B9 | MPP charge server + x402 | B9 | ⟂ | 50m |
| B10 | Prover service (UltraHonk) | B10 | ⟂ | 45m |
| B11 | Confidential token flows | B11 | ⟂ | 60m |
| B12 | CCTP attestation poller | B12 | ⟂ | 40m |
| B13 | Reconciliation + audit | B13 | ⟂ | 35m |
| B14 | `pnpm demo` + README + submission | B14, X3, X5 | | 60m |

**Priority if the clock bites: B1 → B2 → B3 → B5 → B6 → B7 → B4 → B8 → B14.**
B2 is urgent beyond its own value because **Frontend is blocked until it lands.**
Do B2 before B3 even though it feels backwards — fixtures before database.

---

## Phase B0 — Toolchain + infra

### B0.1 Runtime

```bash
# Node 22.12+ is a hard requirement — Smart Account Kit will not run below it
node --version        # must be >= 22.12.0
corepack enable
corepack prepare pnpm@9 --activate
pnpm --version
```

### B0.2 Postgres + Redis

```bash
cat > docker-compose.yml <<'EOF'
services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: payeeproof
      POSTGRES_PASSWORD: payeeproof
      POSTGRES_DB: payeeproof
    ports: ["5432:5432"]
    volumes: ["pgdata:/var/lib/postgresql/data"]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U payeeproof"]
      interval: 3s
      retries: 20
  redis:
    image: redis:7-alpine
    ports: ["6379:6379"]
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 3s
      retries: 20
volumes:
  pgdata:
EOF

docker compose up -d
docker compose ps        # both healthy
```

### B0.3 Python side of the extraction pipeline

```bash
# system
sudo apt-get update && sudo apt-get install -y tesseract-ocr poppler-utils
tesseract --version

# python
python3 -m venv services/worker/.venv
source services/worker/.venv/bin/activate
pip install --upgrade pip
pip install pymupdf pytesseract pillow
python3 -c "import fitz, pytesseract; print('pymupdf', fitz.__doc__)"
```

> **PyMuPDF first, Tesseract second.** Most real invoices are digital PDFs with a
> text layer — PyMuPDF extracts that in milliseconds with perfect fidelity. Only
> fall back to rasterise-and-OCR when the text layer is empty or absurdly short
> (our threshold: fewer than 40 extracted characters). Running Tesseract on every
> upload is slow and *less* accurate on digital PDFs. The pipeline in B5 branches
> on this.

### B0.4 Workspace wiring

`pnpm-workspace.yaml`:

```yaml
packages:
  - 'apps/*'
  - 'services/*'
  - 'packages/*'
```

Root `package.json`:

```json
{
  "name": "payeeproof",
  "private": true,
  "packageManager": "pnpm@9.15.0",
  "engines": { "node": ">=22.12.0" },
  "scripts": {
    "dev":   "concurrently -n api,worker,web -c cyan,magenta,green \"pnpm -F @payeeproof/api dev\" \"pnpm -F @payeeproof/worker dev\" \"pnpm -F @payeeproof/web dev\"",
    "build": "pnpm -r build",
    "test":  "pnpm -r test",
    "typecheck": "pnpm -r typecheck",
    "db:up": "docker compose up -d && pnpm -F @payeeproof/api db:migrate",
    "demo":  "bash scripts/demo.sh"
  },
  "devDependencies": {
    "concurrently": "^9.1.0",
    "typescript": "^5.6.0"
  }
}
```

**Exit check B0:**
```bash
node -v && pnpm -v && docker compose ps && tesseract --version
```
All four succeed; both containers healthy.

---

## Phase B1 — Fastify skeleton, `/health`, `/config`

### B1.1 `services/api/package.json`

```json
{
  "name": "@payeeproof/api",
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/server.ts",
    "build": "tsc -p tsconfig.json",
    "start": "node dist/server.js",
    "typecheck": "tsc --noEmit -p tsconfig.json",
    "test": "vitest run",
    "db:migrate": "prisma migrate deploy",
    "db:push": "prisma db push",
    "db:seed": "tsx prisma/seed.ts",
    "db:studio": "prisma studio"
  },
  "dependencies": {
    "@fastify/cors": "^10.0.0",
    "@fastify/multipart": "^9.0.0",
    "@fastify/static": "^8.0.0",
    "@prisma/client": "^6.0.0",
    "@stellar/stellar-sdk": "^17.4.0",
    "@payeeproof/contract-clients": "workspace:*",
    "@payeeproof/mldsa": "workspace:*",
    "@payeeproof/shared-types": "workspace:*",
    "bullmq": "^5.0.0",
    "fastify": "^5.1.0",
    "ioredis": "^5.4.0",
    "pino-pretty": "^13.0.0",
    "zod": "^3.23.0"
  },
  "devDependencies": {
    "prisma": "^6.0.0",
    "tsx": "^4.19.0",
    "typescript": "^5.6.0",
    "vitest": "^2.1.0"
  }
}
```

### B1.2 `services/api/src/env.ts`

Fail fast and loudly. A missing env var at hour 25 must not present as a 500.

```ts
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3001),
  LOG_LEVEL: z.string().default('info'),

  STELLAR_NETWORK_PASSPHRASE: z.string(),
  STELLAR_RPC_URL: z.string().url(),
  STELLAR_HORIZON_URL: z.string().url(),

  DATABASE_URL: z.string(),
  REDIS_URL: z.string(),

  PLATFORM_SECRET_KEY: z.string().startsWith('S').optional(),

  LLM_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().default('claude-sonnet-4-5'),
  LLM_BASE_URL: z.string().url().optional(),

  SMART_ACCOUNT_WASM_HASH: z.string().length(64),
  WEBAUTHN_VERIFIER_ADDRESS: z.string().startsWith('C'),

  MPP_RECIPIENT_PUBLIC_KEY: z.string().startsWith('G').optional(),
  MPP_PRICE_USDC: z.string().default('0.01'),
  X402_FACILITATOR_URL: z.string().url().optional(),
  X402_FACILITATOR_API_KEY: z.string().optional(),

  CCTP_ATTESTATION_API: z.string().url().default('https://iris-api-sandbox.circle.com'),

  MOCK_CHAIN: z.coerce.boolean().default(false),
  USE_FIXTURES: z.coerce.boolean().default(false),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('✖ Invalid environment:\n', parsed.error.flatten().fieldErrors);
  process.exit(1);
}
export const env = parsed.data;
```

### B1.3 `services/api/src/chain.ts`

One RPC client, one place.

```ts
import { rpc, Networks, Keypair } from '@stellar/stellar-sdk';
import { env } from './env.js';

export const server = new rpc.Server(env.STELLAR_RPC_URL, {
  allowHttp: env.STELLAR_RPC_URL.startsWith('http://'),
});

export const NETWORK_PASSPHRASE = env.STELLAR_NETWORK_PASSPHRASE;

/** The platform account. Testnet only — pays fees and sponsors deploys. */
export function platformKeypair(): Keypair {
  if (!env.PLATFORM_SECRET_KEY) {
    throw new Error('PLATFORM_SECRET_KEY is not set — run scripts/bootstrap-keys.sh');
  }
  return Keypair.fromSecret(env.PLATFORM_SECRET_KEY);
}

export async function chainHealth() {
  try {
    const h = await server.getHealth();
    const n = await server.getNetwork();
    return { ok: h.status === 'healthy', protocol: n.protocolVersion, passphrase: n.passphrase };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
```

### B1.4 `services/api/src/reply.ts`

The `ApiResponse` envelope from 00-CONTRACT §10, enforced in one place.

```ts
import type { FastifyReply } from 'fastify';

export function ok<T>(reply: FastifyReply, data: T, status = 200) {
  return reply.status(status).send({
    ok: true,
    data,
    meta: { requestId: reply.request.id, tookMs: reply.elapsedTime },
  });
}

export function fail(
  reply: FastifyReply,
  status: number,
  code: string,
  message: string,
  details?: unknown,
) {
  return reply.status(status).send({
    ok: false,
    error: { code, message, details },
    meta: { requestId: reply.request.id },
  });
}
```

### B1.5 `services/api/src/server.ts`

```ts
import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import { env } from './env.js';
import { chainHealth } from './chain.js';
import { ok, fail } from './reply.js';
import { registerRoutes } from './routes/index.js';
import { prisma } from './db.js';
import { redis } from './queue.js';

const app = Fastify({
  logger: {
    level: env.LOG_LEVEL,
    transport: env.NODE_ENV === 'development' ? { target: 'pino-pretty' } : undefined,
  },
  bodyLimit: 25 * 1024 * 1024,
});

await app.register(cors, { origin: true, credentials: true });
await app.register(multipart, {
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
});

app.setErrorHandler((err, _req, reply) => {
  app.log.error(err);
  if ((err as any).validation) {
    return fail(reply, 422, 'VALIDATION_FAILED', 'Request failed validation',
      (err as any).validation);
  }
  return fail(reply, 500, 'INTERNAL', err.message);
});

app.get('/api/v1/health', async (_req, reply) => {
  const chain = await chainHealth();
  let db = false, cache = false;
  try { await prisma.$queryRaw`SELECT 1`; db = true; } catch {}
  try { cache = (await redis.ping()) === 'PONG'; } catch {}
  return ok(reply, {
    status: chain.ok && db && cache ? 'healthy' : 'degraded',
    chain, db, redis: cache,
    mockChain: env.MOCK_CHAIN, fixtures: env.USE_FIXTURES,
  });
});

await registerRoutes(app);

await app.listen({ port: env.PORT, host: '0.0.0.0' });
app.log.info(`api on :${env.PORT}`);
```

### B1.6 `services/api/src/routes/config.ts`

**Frontend's only source of chain truth.** It never reads `testnet.json` itself.

```ts
import type { FastifyInstance } from 'fastify';
import { EXTERNAL, OURS, NETWORK } from '@payeeproof/contract-clients';
import { env } from '../env.js';
import { ok } from '../reply.js';

export async function configRoutes(app: FastifyInstance) {
  app.get('/api/v1/config', async (_req, reply) =>
    ok(reply, {
      network: {
        passphrase: NETWORK.passphrase,
        rpcUrl: env.STELLAR_RPC_URL,
        explorerBase: 'https://stellar.expert/explorer/testnet',
      },
      contracts: OURS,
      external: {
        usdcSac: EXTERNAL.usdc_sac,
        smartAccountWasmHash: env.SMART_ACCOUNT_WASM_HASH,
        webauthnVerifier: env.WEBAUTHN_VERIFIER_ADDRESS,
        cctpForwarder: EXTERNAL.cctp_forwarder,
        blendPool: EXTERNAL.blend_testnet_pool_v2,
      },
      features: {
        confidential: OURS.confidential_token?.startsWith('TODO_') === false,
        proofs: OURS.po_range_verifier?.startsWith('TODO_') === false,
        treasury: OURS.treasury_adapter?.startsWith('TODO_') === false,
        agentPayments: Boolean(env.MPP_RECIPIENT_PUBLIC_KEY),
      },
    }),
  );
}
```

> The `features` block is how the frontend hides what is not deployed yet without
> hard-coding anything. Frontend reads it once on boot and greys out the
> corresponding nav items. That means **A's deploy progress automatically unlocks
> UI** with no frontend commit.

**Exit check B1:**
```bash
curl -s localhost:3001/api/v1/health | jq
curl -s localhost:3001/api/v1/config | jq .features
```
Health returns `status: healthy` once Postgres and Redis are up. Config returns the
feature flags.
→ **Gate B1 cleared.**

---

## Phase B2 — All routes with fixtures ⭐ (unblocks Frontend)

**Frontend cannot start until this lands. Do it now, before the database.**

The goal: **every route in 00-CONTRACT §10 exists, validates its input, and returns
a correctly-shaped response** — from a fixture if `USE_FIXTURES=true`. Frontend
flips `NEXT_PUBLIC_API_MOCK=false` and builds every page against real HTTP.

### B2.1 `packages/shared-types/src/index.ts`

The zod schemas are the contract. Frontend imports the inferred types.

```ts
import { z } from 'zod';

export const SupplierStatus = z.enum(['PENDING', 'ACTIVE', 'SUSPENDED']);
export type SupplierStatus = z.infer<typeof SupplierStatus>;

export const InvoiceStatus = z.enum([
  'UPLOADED', 'EXTRACTED', 'EXTRACTION_FAILED',
  'VERIFIED', 'BLOCKED', 'APPROVED', 'SETTLED', 'SETTLEMENT_FAILED',
]);
export type InvoiceStatus = z.infer<typeof InvoiceStatus>;

export const FindingCode = z.enum([
  'BENEFICIARY_MISMATCH', 'UNREGISTERED_SUPPLIER', 'AMOUNT_OVER_POLICY',
  'DUPLICATE_INVOICE', 'SUPPLIER_SUSPENDED', 'DESTINATION_RECENTLY_CHANGED',
  'CURRENCY_MISMATCH',
]);
export type FindingCode = z.infer<typeof FindingCode>;

export const Severity = z.enum(['BLOCK', 'WARN', 'INFO']);

export const Supplier = z.object({
  supplierId: z.string(),
  legalName: z.string(),
  taxId: z.string(),
  payoutDestination: z.string(),
  mldsaPublicKey: z.string().nullable(),
  status: SupplierStatus,
  metadataHash: z.string(),
  nonce: z.string(),                 // bigint over the wire
  lastChangeAt: z.string().nullable(),
  onChain: z.boolean(),
  createdAt: z.string(),
});
export type Supplier = z.infer<typeof Supplier>;

export const Extraction = z.object({
  invoiceNumber: z.string().nullable(),
  supplierNameRaw: z.string().nullable(),
  amountRaw: z.string().nullable(),
  amountMinor: z.string().nullable(),
  currency: z.string().nullable(),
  beneficiary: z.string().nullable(),
  dueDate: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  engine: z.enum(['pymupdf', 'tesseract', 'hybrid']),
  rawText: z.string().optional(),
});
export type Extraction = z.infer<typeof Extraction>;

export const FraudFinding = z.object({
  findingId: z.string(),
  code: FindingCode,
  severity: Severity,
  expected: z.string(),
  observed: z.string(),
  detail: z.string(),
});
export type FraudFinding = z.infer<typeof FraudFinding>;

export const Invoice = z.object({
  invoiceId: z.string(),
  invoiceHash: z.string().nullable(),
  supplierId: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  amountMinor: z.string().nullable(),
  currency: z.string().nullable(),
  beneficiary: z.string().nullable(),
  dueDate: z.string().nullable(),
  docSha256: z.string(),
  fileName: z.string(),
  status: InvoiceStatus,
  verdictId: z.string().nullable(),
  settlementTxHash: z.string().nullable(),
  createdAt: z.string(),
});
export type Invoice = z.infer<typeof Invoice>;

export const Verdict = z.object({
  verdictId: z.string(),
  invoiceHash: z.string(),
  supplierId: z.string(),
  policyHash: z.string(),
  intentHash: z.string(),
  registryHash: z.string(),
  contextHash: z.string(),
  allowed: z.boolean(),
  reason: z.string(),
  expiry: z.string(),
});
export type Verdict = z.infer<typeof Verdict>;

// ── request bodies ──
export const CreateSupplierBody = z.object({
  legalName: z.string().min(2),
  taxId: z.string().min(2),
  payoutDestination: z.string().min(56),
  mldsaPublicKey: z.string().optional(),
  generateKey: z.boolean().default(false),
});

export const DestinationChangeBody = z.object({
  newDestination: z.string().min(56),
  signature: z.string().optional(),     // base64url; omitted ⇒ server signs with the demo seed
  nonce: z.coerce.number().int().positive().optional(),
});

export const ApproveInvoiceBody = z.object({
  authEntryXdr: z.string().optional(),
  confirmText: z.string().optional(),
});

export const PayInvoiceBody = z.object({
  mode: z.enum(['public', 'confidential']).default('public'),
  authEntryXdr: z.string().optional(),
});
```

### B2.2 Fixtures

`services/api/src/fixtures/index.ts` — realistic, demo-shaped, not `"foo"`:

```ts
import type { Supplier, Invoice, FraudFinding, Verdict } from '@payeeproof/shared-types';

export const SUPPLIER_NORTHWIND: Supplier = {
  supplierId: 'a3f1c2'.padEnd(64, '0'),
  legalName: 'Northwind Components Ltd',
  taxId: 'GB-1234567',
  payoutDestination: 'GDEMOGOODDESTINATION000000000000000000000000000000000000',
  mldsaPublicKey: 'BASE64URL_1952_BYTES',
  status: 'ACTIVE',
  metadataHash: '00'.repeat(32),
  nonce: '0',
  lastChangeAt: null,
  onChain: true,
  createdAt: new Date().toISOString(),
};

export const INVOICE_CLEAN: Invoice = {
  invoiceId: '11111111-1111-4111-8111-111111111111',
  invoiceHash: 'b7'.repeat(32),
  supplierId: SUPPLIER_NORTHWIND.supplierId,
  invoiceNumber: 'NW-2026-0481',
  amountMinor: '50000000000',          // $5,000.00 at 7 decimals
  currency: 'USDC',
  beneficiary: SUPPLIER_NORTHWIND.payoutDestination,
  dueDate: '2027-01-28',
  docSha256: 'aa'.repeat(32),
  fileName: 'northwind-NW-2026-0481.pdf',
  status: 'VERIFIED',
  verdictId: 'c9'.repeat(32),
  settlementTxHash: null,
  createdAt: new Date().toISOString(),
};

export const INVOICE_TAMPERED: Invoice = {
  ...INVOICE_CLEAN,
  invoiceId: '22222222-2222-4222-8222-222222222222',
  invoiceHash: 'd4'.repeat(32),
  beneficiary: 'GDEMOATTACKERDESTINATION00000000000000000000000000000000',
  fileName: 'northwind-NW-2026-0481-REVISED.pdf',
  status: 'BLOCKED',
  verdictId: null,
};

export const FINDING_MISMATCH: FraudFinding = {
  findingId: '33333333-3333-4333-8333-333333333333',
  code: 'BENEFICIARY_MISMATCH',
  severity: 'BLOCK',
  expected: SUPPLIER_NORTHWIND.payoutDestination,
  observed: INVOICE_TAMPERED.beneficiary!,
  detail:
    'This invoice asks to be paid to an address Northwind Components Ltd has never ' +
    'authorised. The supplier\u2019s registered payout address is unchanged and no ' +
    'signed destination change is pending.',
};
```

### B2.3 Route registration

`services/api/src/routes/index.ts`:

```ts
import type { FastifyInstance } from 'fastify';
import { configRoutes } from './config.js';
import { supplierRoutes } from './suppliers.js';
import { invoiceRoutes } from './invoices.js';
import { verdictRoutes } from './verdicts.js';
import { treasuryRoutes } from './treasury.js';
import { rateRoutes } from './rates.js';
import { reconRoutes } from './reconciliation.js';
import { auditRoutes } from './audit.js';
import { agentRoutes } from './agent.js';
import { streamRoutes } from './stream.js';

export async function registerRoutes(app: FastifyInstance) {
  await Promise.all([
    configRoutes(app), supplierRoutes(app), invoiceRoutes(app),
    verdictRoutes(app), treasuryRoutes(app), rateRoutes(app),
    reconRoutes(app), auditRoutes(app), agentRoutes(app), streamRoutes(app),
  ]);
}
```

Every handler follows this shape — validate, branch on fixtures, do the real thing:

```ts
app.post('/api/v1/suppliers', async (req, reply) => {
  const body = CreateSupplierBody.safeParse(req.body);
  if (!body.success) {
    return fail(reply, 422, 'VALIDATION_FAILED', 'Invalid supplier',
      body.error.flatten());
  }
  if (env.USE_FIXTURES) return ok(reply, SUPPLIER_NORTHWIND, 201);
  return ok(reply, await createSupplier(body.data), 201);
});
```

### B2.4 The route checklist

Tick every one. A 404 here costs Frontend an hour.

```
GET    /api/v1/health                                        ✅ B1
GET    /api/v1/config                                        ✅ B1
POST   /api/v1/suppliers                                     ☐
GET    /api/v1/suppliers                                     ☐
GET    /api/v1/suppliers/:supplierId                         ☐
POST   /api/v1/suppliers/:supplierId/keys                    ☐
POST   /api/v1/suppliers/:supplierId/destination-change      ☐
POST   /api/v1/suppliers/:supplierId/destination-change/approve  ☐
POST   /api/v1/suppliers/:supplierId/suspend                 ☐
POST   /api/v1/invoices                        (multipart)   ☐
GET    /api/v1/invoices                                      ☐
GET    /api/v1/invoices/:invoiceId                           ☐
GET    /api/v1/invoices/:invoiceId/document                  ☐
POST   /api/v1/invoices/:invoiceId/screen                    ☐
POST   /api/v1/invoices/:invoiceId/approve                   ☐
POST   /api/v1/invoices/:invoiceId/pay                       ☐
GET    /api/v1/verdicts/:verdictId                           ☐
GET    /api/v1/treasury                                      ☐
POST   /api/v1/treasury/supply                               ☐
POST   /api/v1/treasury/withdraw                             ☐
GET    /api/v1/treasury/cctp/:txHash                         ☐
POST   /api/v1/treasury/cctp/mint                            ☐
GET    /api/v1/rates                                         ☐
GET    /api/v1/reconciliation                                ☐
GET    /api/v1/audit                                         ☐
GET    /api/v1/agent/catalog                                 ☐
GET    /api/v1/agent/supplier-verification/:supplierId  (402) ☐
GET    /api/v1/stream                              (SSE)     ☐
```

**Exit check B2:**
```bash
USE_FIXTURES=true pnpm -F @payeeproof/api dev
bash scripts/smoke-routes.sh     # curls every path, asserts no 404 and ok:true
```
Write `scripts/smoke-routes.sh` as a loop over the list above. Frontend confirms it
can set `NEXT_PUBLIC_API_MOCK=false` and still render.
→ **Gate B2 cleared. Message Frontend immediately: "API is up with fixtures, drop your mocks."**

---

## Phase B3 — Prisma schema + migrate + seed

### B3.1 `services/api/prisma/schema.prisma`

Field names mirror 00-CONTRACT §7 exactly. `BigInt` for money, never `Float`.

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum SupplierStatus { PENDING ACTIVE SUSPENDED }

enum InvoiceStatus {
  UPLOADED EXTRACTED EXTRACTION_FAILED
  VERIFIED BLOCKED APPROVED SETTLED SETTLEMENT_FAILED
}

enum FindingCode {
  BENEFICIARY_MISMATCH UNREGISTERED_SUPPLIER AMOUNT_OVER_POLICY
  DUPLICATE_INVOICE SUPPLIER_SUSPENDED DESTINATION_RECENTLY_CHANGED
  CURRENCY_MISMATCH
}

enum Severity { BLOCK WARN INFO }

model Supplier {
  id                String          @id @default(uuid())
  supplierId        String          @unique            // hex32, derived
  legalName         String
  taxId             String
  payoutDestination String
  mldsaPublicKey    String?                            // base64url
  mldsaSeedRef      String?                            // key id, NOT the seed
  status            SupplierStatus  @default(PENDING)
  metadataHash      String
  nonce             BigInt          @default(0)
  lastChangeAt      DateTime?
  onChain           Boolean         @default(false)
  registerTxHash    String?
  createdAt         DateTime        @default(now())
  updatedAt         DateTime        @updatedAt

  invoices          Invoice[]
  changes           DestinationChange[]

  @@index([legalName])
  @@index([status])
}

model DestinationChange {
  id             String    @id @default(uuid())
  supplier       Supplier  @relation(fields: [supplierDbId], references: [id])
  supplierDbId   String
  oldDestination String
  newDestination String
  nonce          BigInt
  signature      String                                 // base64url, 3309 bytes
  requestTxHash  String?
  approveTxHash  String?
  approvedAt     DateTime?
  createdAt      DateTime  @default(now())

  @@index([supplierDbId, createdAt])
}

model Invoice {
  id               String        @id @default(uuid())
  invoiceHash      String?       @unique
  supplier         Supplier?     @relation(fields: [supplierDbId], references: [id])
  supplierDbId     String?
  supplierId       String?
  invoiceNumber    String?
  amountMinor      BigInt?
  currency         String?
  beneficiary      String?
  dueDate          DateTime?
  docSha256        String
  fileName         String
  filePath         String
  mimeType         String
  status           InvoiceStatus @default(UPLOADED)
  verdictId        String?
  submitTxHash     String?
  settlementTxHash String?
  settledAmount    BigInt?
  createdAt        DateTime      @default(now())
  updatedAt        DateTime      @updatedAt

  extraction       Extraction?
  findings         FraudFinding[]
  audit            AuditEntry[]

  @@index([status])
  @@index([supplierId])
  @@index([docSha256])
}

model Extraction {
  id              String   @id @default(uuid())
  invoice         Invoice  @relation(fields: [invoiceDbId], references: [id])
  invoiceDbId     String   @unique
  invoiceNumber   String?
  supplierNameRaw String?
  amountRaw       String?
  amountMinor     BigInt?
  currency        String?
  beneficiary     String?
  dueDate         DateTime?
  confidence      Float    @default(0)
  engine          String
  rawText         String?  @db.Text
  llmResponse     Json?
  createdAt       DateTime @default(now())
}

model FraudFinding {
  id          String      @id @default(uuid())
  invoice     Invoice     @relation(fields: [invoiceDbId], references: [id])
  invoiceDbId String
  code        FindingCode
  severity    Severity
  expected    String
  observed    String
  detail      String      @db.Text
  createdAt   DateTime    @default(now())

  @@index([invoiceDbId])
  @@index([code])
}

model AuditEntry {
  id          String   @id @default(uuid())
  invoice     Invoice? @relation(fields: [invoiceDbId], references: [id])
  invoiceDbId String?
  actor       String                                    // G.../C... or "system"
  action      String
  detail      Json?
  txHash      String?
  ledger      Int?
  createdAt   DateTime @default(now())

  @@index([invoiceDbId, createdAt])
  @@index([action])
}

model AgentPayment {
  id          String   @id @default(uuid())
  protocol    String                                    // "mpp" | "x402"
  resource    String
  payer       String
  amountMinor BigInt
  txHash      String?
  receipt     Json?
  createdAt   DateTime @default(now())
}

model TreasuryEvent {
  id          String   @id @default(uuid())
  kind        String                                    // supply|withdraw|cctp_burn|cctp_mint
  amountMinor BigInt
  txHash      String?
  meta        Json?
  createdAt   DateTime @default(now())
}
```

> **`BigInt` over the wire.** Prisma returns `BigInt`, `JSON.stringify` throws on
> it. Add this once in `services/api/src/db.ts` and never think about it again:
>
> ```ts
> // @ts-expect-error augmenting the prototype on purpose
> BigInt.prototype.toJSON = function () { return this.toString(); };
> ```
>
> All `amountMinor` fields therefore arrive at the frontend as **decimal strings**,
> which is what 00-CONTRACT §7 specifies. Frontend never does arithmetic on them
> without `BigInt()`.

### B3.2 `services/api/src/db.ts`

```ts
import { PrismaClient } from '@prisma/client';

// @ts-expect-error intentional
BigInt.prototype.toJSON = function () { return this.toString(); };

export const prisma = new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});
```

### B3.3 Money helpers — `services/api/src/money.ts`

```ts
/** Stellar assets carry 7 decimals. $5,000.00 → 50_000_000_000n */
export const STELLAR_DECIMALS = 7n;
export const SCALE = 10n ** STELLAR_DECIMALS;

/** "5,000.00" | "$5,000.00" | "5000" → 50000000000n */
export function parseAmountToMinor(raw: string): bigint {
  const cleaned = raw.replace(/[^0-9.,-]/g, '').replace(/,/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error(`unparseable amount: ${raw}`);
  }
  const [whole, frac = ''] = cleaned.split('.');
  const fracPadded = (frac + '0'.repeat(Number(STELLAR_DECIMALS))).slice(0, 7);
  return BigInt(whole) * SCALE + BigInt(fracPadded);
}

/** 50000000000n → "5000.0000000" */
export function formatMinor(minor: bigint): string {
  const neg = minor < 0n;
  const v = neg ? -minor : minor;
  const whole = v / SCALE;
  const frac = (v % SCALE).toString().padStart(7, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}

/** 50000000000n → "$5,000.00" for the UI */
export function formatDisplay(minor: bigint, currency = 'USDC'): string {
  const s = formatMinor(minor);
  const [w, f] = s.split('.');
  const grouped = w.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${grouped}.${f.slice(0, 2)} ${currency}`;
}
```

`services/api/test/money.test.ts` — write this now, it catches the single most
likely money bug in the project:

```ts
import { describe, it, expect } from 'vitest';
import { parseAmountToMinor, formatMinor, formatDisplay } from '../src/money.js';

describe('money', () => {
  it('parses the demo amount exactly', () => {
    expect(parseAmountToMinor('$5,000.00')).toBe(50_000_000_000n);
    expect(parseAmountToMinor('5000')).toBe(50_000_000_000n);
    expect(parseAmountToMinor('5000.0000000')).toBe(50_000_000_000n);
  });
  it('round-trips', () => {
    expect(formatMinor(50_000_000_000n)).toBe('5000.0000000');
    expect(formatDisplay(50_000_000_000n)).toBe('5,000.00 USDC');
  });
  it('does not lose the 7th decimal', () => {
    expect(parseAmountToMinor('0.1234567')).toBe(1_234_567n);
  });
  it('rejects junk', () => {
    expect(() => parseAmountToMinor('five thousand')).toThrow();
  });
});
```

### B3.4 Migrate + seed

```bash
pnpm -F @payeeproof/api exec prisma migrate dev --name init
pnpm -F @payeeproof/api db:seed
```

`services/api/prisma/seed.ts` creates Northwind Components, its policy row, and
nothing else. Invoices come from the demo upload, not from seed — a judge should
watch the pipeline run, not see pre-cooked rows.

**Exit check B3:**
```bash
pnpm -F @payeeproof/api test        # money tests green
pnpm -F @payeeproof/api db:studio   # Supplier row visible
```
→ **Gate B3 cleared.**

---

## Phase B4 — ML-DSA signing service

You do **not** implement the message format or the signing. Backend A owns
`packages/mldsa`. You call it. If you find yourself writing `new TextEncoder()
.encode('PAYEEPROOF')`, stop — you are duplicating A's code and the two will drift.

### B4.1 Key custody for the demo

A real supplier holds its own ML-DSA seed. For the demo we hold one seed for
"Northwind Components" so the flow is watchable. Be explicit about this in the UI
and the README — it is a demo affordance, not a design claim.

`services/api/src/services/supplier-keys.ts`:

```ts
import { newSupplierKeypair, signDestChange } from '@payeeproof/mldsa';
import { destChangeMessage } from '@payeeproof/mldsa';
import { env } from '../env.js';
import { prisma } from '../db.js';

/** Dev-only. Generates a demo keypair and stores ONLY the public key in the DB. */
export async function generateDemoKey(supplierDbId: string) {
  const { seed, verifyingKey } = newSupplierKeypair();
  if (verifyingKey.length !== 1952) {
    throw new Error(`bad ML-DSA-65 verifying key length: ${verifyingKey.length}`);
  }
  // The seed goes to the process-local demo store, never to Postgres.
  demoSeeds.set(supplierDbId, seed);
  await prisma.supplier.update({
    where: { id: supplierDbId },
    data: {
      mldsaPublicKey: Buffer.from(verifyingKey).toString('base64url'),
      mldsaSeedRef: `demo:${supplierDbId}`,
    },
  });
  return { verifyingKey };
}

const demoSeeds = new Map<string, string>();

export function demoSeedFor(supplierDbId: string): string {
  const s = demoSeeds.get(supplierDbId) ?? env.DEMO_SUPPLIER_SEED;
  if (!s) throw new Error('no demo seed available — run chain:seed');
  return s;
}

/**
 * Sign a destination change as the supplier would.
 * The 87-byte message and the 25-byte context both come from packages/mldsa.
 */
export async function signDestinationChange(params: {
  supplierDbId: string;
  supplierIdHex: string;
  newDestination: string;
  nonce: bigint;
}) {
  const message = destChangeMessage({
    supplierId: Buffer.from(params.supplierIdHex, 'hex'),
    newDestination: params.newDestination,
    nonce: params.nonce,
  });
  if (message.length !== 87) {
    throw new Error(`message must be 87 bytes, got ${message.length}`);
  }
  const signature = signDestChange(demoSeedFor(params.supplierDbId), message);
  if (signature.length !== 3309) {
    throw new Error(`signature must be 3309 bytes, got ${signature.length}`);
  }
  return { message, signature };
}
```

> **Those two length assertions are not paranoia.** They are the cheapest possible
> early warning for "A changed the message format and did not tell me" and "the
> wasm signer returned something unexpected". A 3,309-byte signature that is 3,308
> bytes fails on-chain with an opaque host panic; failing here with a clear message
> saves twenty minutes.

### B4.2 The nonce rule

The contract requires `nonce == stored_nonce + 1` exactly. So **always read the
nonce from the chain, never from Postgres**, immediately before signing:

```ts
const onChainNonce = await registry.get_nonce({ supplier_id: supplierIdHex });
const nonce = BigInt(onChainNonce) + 1n;
```

Postgres can lag; the chain cannot. If you sign against a stale nonce you get
`Error(Contract, #7) INVALID_NONCE` and it looks like a signature bug when it is not.

### B4.3 Route wiring

```ts
app.post('/api/v1/suppliers/:supplierId/destination-change', async (req, reply) => {
  const { supplierId } = req.params as { supplierId: string };
  const body = DestinationChangeBody.safeParse(req.body);
  if (!body.success) {
    return fail(reply, 422, 'VALIDATION_FAILED', 'Invalid body', body.error.flatten());
  }

  const supplier = await prisma.supplier.findUnique({ where: { supplierId } });
  if (!supplier) return fail(reply, 404, 'SUPPLIER_NOT_FOUND', 'Supplier is not registered');

  const nonce = await nextNonce(supplierId);

  // Either the supplier sent us a signature, or (demo) we produce one for them.
  let signature: Uint8Array;
  if (body.data.signature) {
    signature = Buffer.from(body.data.signature, 'base64url');
  } else {
    ({ signature } = await signDestinationChange({
      supplierDbId: supplier.id,
      supplierIdHex: supplierId,
      newDestination: body.data.newDestination,
      nonce,
    }));
  }

  const txHash = await submitDestinationChange({
    supplierIdHex: supplierId,
    newDestination: body.data.newDestination,
    nonce,
    signature,
  });

  const change = await prisma.destinationChange.create({
    data: {
      supplierDbId: supplier.id,
      oldDestination: supplier.payoutDestination,
      newDestination: body.data.newDestination,
      nonce,
      signature: Buffer.from(signature).toString('base64url'),
      requestTxHash: txHash,
    },
  });

  await audit(null, 'system', 'destination_change_requested', { change }, txHash);
  return ok(reply, { pending: change, txHash });
});
```

**Exit check B4:**
A real testnet `request_destination_change` transaction submitted from Node,
signed by `mldsa65-wasm`, accepted by the contract. Tx hash posted in the channel.
→ **Gate B4 cleared. This is the joint A+B proof that the crypto works.**

---

## Phase B5 — Extraction pipeline (OCR + LLM)

### B5.1 Queue setup

`services/api/src/queue.ts`:

```ts
import { Queue, QueueEvents } from 'bullmq';
import IORedis from 'ioredis';
import { env } from './env.js';

export const redis = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });

export const extractionQueue = new Queue('extraction', { connection: redis });
export const screeningQueue  = new Queue('screening',  { connection: redis });
export const provingQueue    = new Queue('proving',    { connection: redis });
export const cctpQueue       = new Queue('cctp',       { connection: redis });

export const extractionEvents = new QueueEvents('extraction', { connection: redis });
```

> `maxRetriesPerRequest: null` is **required** by BullMQ on the ioredis connection.
> Without it you get a confusing "Your redis options maxRetriesPerRequest must be
> null" error on the first job.

### B5.2 Upload route

```ts
app.post('/api/v1/invoices', async (req, reply) => {
  const file = await req.file();
  if (!file) return fail(reply, 422, 'NO_FILE', 'Upload a PDF or image');

  const buf = await file.toBuffer();
  const docSha256 = createHash('sha256').update(buf).digest('hex');

  // same bytes uploaded twice → same document, surface it rather than reprocess
  const dupe = await prisma.invoice.findFirst({ where: { docSha256 } });

  const dir = join(process.cwd(), 'uploads');
  await mkdir(dir, { recursive: true });
  const filePath = join(dir, `${docSha256}-${file.filename}`);
  await writeFile(filePath, buf);

  const invoice = await prisma.invoice.create({
    data: {
      docSha256, fileName: file.filename, filePath,
      mimeType: file.mimetype, status: 'UPLOADED',
      supplierId: (req.body as any)?.supplierId ?? null,
    },
  });

  const job = await extractionQueue.add('extract', { invoiceId: invoice.id },
    { attempts: 2, backoff: { type: 'exponential', delay: 2000 } });

  await audit(invoice.id, 'system', 'invoice_uploaded',
    { fileName: file.filename, docSha256, duplicateOf: dupe?.id ?? null });

  return ok(reply, {
    invoiceId: invoice.id,
    status: 'UPLOADED',
    jobId: job.id,
    duplicateOf: dupe?.id ?? null,
  }, 201);
});
```

### B5.3 The Python text extractor

`services/worker/python/extract_text.py` — one job, text only, no intelligence:

```python
#!/usr/bin/env python3
"""Extract text from a PDF or image. Prints JSON to stdout.

Strategy: try the PDF text layer first (fast, exact). Fall back to rasterise +
Tesseract only when the text layer is effectively empty.
"""
import json, sys, io

MIN_CHARS = 40
DPI = 200


def from_pdf_text_layer(path):
    import fitz
    doc = fitz.open(path)
    pages = [p.get_text("text") for p in doc]
    doc.close()
    return "\n".join(pages)


def from_pdf_ocr(path):
    import fitz, pytesseract
    from PIL import Image
    doc = fitz.open(path)
    out = []
    zoom = DPI / 72
    for p in doc:
        pix = p.get_pixmap(matrix=fitz.Matrix(zoom, zoom))
        img = Image.open(io.BytesIO(pix.tobytes("png")))
        out.append(pytesseract.image_to_string(img))
    doc.close()
    return "\n".join(out)


def from_image(path):
    import pytesseract
    from PIL import Image
    return pytesseract.image_to_string(Image.open(path))


def main():
    path = sys.argv[1]
    mime = sys.argv[2] if len(sys.argv) > 2 else ""
    try:
        if mime == "application/pdf" or path.lower().endswith(".pdf"):
            text = from_pdf_text_layer(path)
            engine = "pymupdf"
            if len(text.strip()) < MIN_CHARS:
                text = from_pdf_ocr(path)
                engine = "tesseract"
        else:
            text = from_image(path)
            engine = "tesseract"
        print(json.dumps({"ok": True, "engine": engine, "text": text}))
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": str(e)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
```

### B5.4 The LLM field extractor

`services/worker/src/extract/llm.ts`:

```ts
const SYSTEM = `You extract structured fields from a supplier invoice.
Return ONLY a JSON object, no prose, no markdown fence.

Schema:
{
  "invoiceNumber": string | null,
  "supplierName":  string | null,
  "amount":        string | null,   // as printed, e.g. "5,000.00"
  "currency":      string | null,   // ISO-ish: USD, EUR, USDC, EURC
  "beneficiary":   string | null,   // Stellar address: 56 chars, starts G or C
  "dueDate":       string | null,   // ISO 8601 date
  "confidence":    number           // 0..1, your own honest estimate
}

Rules:
- "beneficiary" must be a Stellar public key (G...) or contract (C...), 56 chars.
  If the document shows an IBAN, a bank account, or anything else, return null.
- Never invent a value. null is always better than a guess.
- "amount" is the TOTAL PAYABLE, not a subtotal or a line item.
- If several addresses appear, choose the one labelled as the payment or
  remittance destination.`;

export async function extractFields(rawText: string) {
  const res = await fetch(`${process.env.LLM_BASE_URL}/v1/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.LLM_API_KEY!,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: process.env.LLM_MODEL,
      max_tokens: 1024,
      system: SYSTEM,
      messages: [{ role: 'user', content: rawText.slice(0, 24_000) }],
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${await res.text()}`);
  const body = await res.json();
  const text: string = body.content?.[0]?.text ?? '';
  const json = text.replace(/^```(?:json)?|```$/g, '').trim();
  return JSON.parse(json);
}
```

### B5.5 Regex backstop — do not skip this

The LLM may be unavailable, rate-limited, or wrong. A **deterministic extractor
runs alongside it and wins on conflict for the one field that matters: the Stellar
address.** An address is a strict 56-character strkey — regex is strictly better
than an LLM here, and the whole fraud demo hinges on reading it correctly.

```ts
import { StrKey } from '@stellar/stellar-sdk';

const STRKEY = /\b[GC][A-Z2-7]{55}\b/g;

export function findStellarAddresses(text: string): string[] {
  const hits = text.match(STRKEY) ?? [];
  return [...new Set(hits)].filter(
    (a) => StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a),
  );
}

const AMOUNT = /(?:total|amount\s+due|balance\s+due|total\s+payable)\s*[:\-]?\s*[$€]?\s*([\d,]+\.\d{2})/i;
const INVOICE_NO = /(?:invoice\s*(?:no|number|#)|inv\s*#)\s*[:\-]?\s*([A-Z0-9\-\/]{3,})/i;

export function regexExtract(text: string) {
  const addresses = findStellarAddresses(text);
  return {
    beneficiary: addresses.length === 1 ? addresses[0] : null,
    allAddresses: addresses,
    amountRaw: text.match(AMOUNT)?.[1] ?? null,
    invoiceNumber: text.match(INVOICE_NO)?.[1] ?? null,
  };
}
```

**Merge rule, in `merge.ts`:**

```ts
export function mergeExtraction(llm: any, rx: ReturnType<typeof regexExtract>) {
  // The address is the security-critical field. Regex wins when it is unambiguous.
  const beneficiary =
    rx.beneficiary ??
    (llm.beneficiary && StrKey.isValidEd25519PublicKey(llm.beneficiary)
      ? llm.beneficiary
      : null);

  // More than one address on the document is itself worth flagging later.
  const ambiguous = rx.allAddresses.length > 1;

  return {
    invoiceNumber: llm.invoiceNumber ?? rx.invoiceNumber,
    supplierNameRaw: llm.supplierName ?? null,
    amountRaw: llm.amount ?? rx.amountRaw,
    currency: (llm.currency ?? 'USDC').toUpperCase(),
    beneficiary,
    dueDate: llm.dueDate ?? null,
    confidence: ambiguous ? Math.min(llm.confidence ?? 0.5, 0.4) : (llm.confidence ?? 0.5),
    engine: 'hybrid' as const,
    ambiguousAddresses: rx.allAddresses,
  };
}
```

### B5.6 The worker

`services/worker/src/workers/extraction.ts`:

```ts
import { Worker } from 'bullmq';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { prisma } from '@payeeproof/api/src/db.js';
import { parseAmountToMinor } from '@payeeproof/api/src/money.js';
import { extractFields } from '../extract/llm.js';
import { regexExtract } from '../extract/regex.js';
import { mergeExtraction } from '../extract/merge.js';
import { publish } from '../stream.js';
import { screeningQueue } from '@payeeproof/api/src/queue.js';

const run = promisify(execFile);

export const extractionWorker = new Worker(
  'extraction',
  async (job) => {
    const { invoiceId } = job.data as { invoiceId: string };
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });

    publish('invoice.extracting', { invoiceId, step: 'ocr' });
    const { stdout } = await run('python3', [
      'services/worker/python/extract_text.py', inv.filePath, inv.mimeType,
    ], { maxBuffer: 20 * 1024 * 1024 });
    const textResult = JSON.parse(stdout);
    if (!textResult.ok) throw new Error(`text extraction failed: ${textResult.error}`);

    publish('invoice.extracting', { invoiceId, step: 'llm' });
    const rx = regexExtract(textResult.text);
    let llm: any = {};
    try {
      llm = await extractFields(textResult.text);
    } catch (e) {
      job.log(`LLM failed, continuing on regex only: ${(e as Error).message}`);
    }

    publish('invoice.extracting', { invoiceId, step: 'normalise' });
    const merged = mergeExtraction(llm, rx);

    let amountMinor: bigint | null = null;
    try {
      if (merged.amountRaw) amountMinor = parseAmountToMinor(merged.amountRaw);
    } catch { /* leave null; screening will flag it */ }

    await prisma.extraction.upsert({
      where: { invoiceDbId: invoiceId },
      create: {
        invoiceDbId: invoiceId, ...merged, amountMinor,
        dueDate: merged.dueDate ? new Date(merged.dueDate) : null,
        rawText: textResult.text.slice(0, 50_000),
        llmResponse: llm,
        engine: textResult.engine,
      },
      update: { ...merged, amountMinor, llmResponse: llm, engine: textResult.engine },
    });

    await prisma.invoice.update({
      where: { id: invoiceId },
      data: {
        status: 'EXTRACTED',
        invoiceNumber: merged.invoiceNumber,
        amountMinor, currency: merged.currency,
        beneficiary: merged.beneficiary,
        dueDate: merged.dueDate ? new Date(merged.dueDate) : null,
      },
    });

    publish('invoice.extracted', { invoiceId, extraction: merged });
    await screeningQueue.add('screen', { invoiceId });
    return { ok: true };
  },
  { connection: redis, concurrency: 2 },
);

extractionWorker.on('failed', async (job, err) => {
  if (!job) return;
  await prisma.invoice.update({
    where: { id: job.data.invoiceId },
    data: { status: 'EXTRACTION_FAILED' },
  });
  publish('invoice.extraction_failed', { invoiceId: job.data.invoiceId, error: err.message });
});
```

### B5.7 Demo invoice fixtures — build these early

You need two PDFs that differ in exactly one field. Generate them, do not hunt for
them:

```bash
mkdir -p fixtures/invoices
# Write a small HTML invoice template with {{BENEFICIARY}} and render twice.
node scripts/make-invoice.mjs \
  --out fixtures/invoices/northwind-clean.pdf \
  --number NW-2026-0481 --amount "5,000.00" --currency USDC \
  --beneficiary "$DEMO_GOOD_DESTINATION"

node scripts/make-invoice.mjs \
  --out fixtures/invoices/northwind-tampered.pdf \
  --number NW-2026-0481 --amount "5,000.00" --currency USDC \
  --beneficiary "$DEMO_ATTACKER_DESTINATION"
```

Use a headless-Chrome-free renderer if you can — a simple HTML→PDF via
`pdf-lib` or even a LaTeX-free `wkhtmltopdf` is enough. **What matters is that the
two files are byte-different only in the payout address**, so the demo is honest:
the fraud is a one-field change, exactly as it is in the real world.

**Exit check B5:**
```bash
curl -F file=@fixtures/invoices/northwind-clean.pdf localhost:3001/api/v1/invoices
sleep 8
curl -s localhost:3001/api/v1/invoices/<id> | jq '.data | {status, amountMinor, beneficiary, invoiceNumber}'
```
Returns `status: "EXTRACTED"` (then `VERIFIED` after B7), `amountMinor:
"50000000000"`, and the correct `G...` beneficiary.
→ **Gate B5 cleared.**

---

## Phase B6 — Fraud engine, all 7 codes

### B6.1 The engine

`services/api/src/services/fraud.ts`. Pure function, no I/O, fully unit-testable.
I/O happens in B7.

```ts
import type { FindingCode } from '@payeeproof/shared-types';

export interface ScreeningInput {
  invoice: {
    id: string;
    invoiceNumber: string | null;
    amountMinor: bigint | null;
    currency: string | null;
    beneficiary: string | null;
    docSha256: string;
    ambiguousAddresses?: string[];
  };
  supplier: {
    supplierId: string;
    legalName: string;
    status: 'PENDING' | 'ACTIVE' | 'SUSPENDED';
    payoutDestination: string;
    lastChangeAt: Date | null;
  } | null;
  policy: {
    maxAmountMinor: bigint;
    allowedCurrencies: string[];
    cooldownSecs: number;
  };
  /** Set when invoice_registry already holds this invoice_hash. */
  duplicateOnChain: boolean;
  /** Set when another DB invoice shares this docSha256. */
  duplicateInDb: boolean;
  now: Date;
}

export interface Finding {
  code: FindingCode;
  severity: 'BLOCK' | 'WARN' | 'INFO';
  expected: string;
  observed: string;
  detail: string;
}

export function screen(input: ScreeningInput): Finding[] {
  const f: Finding[] = [];
  const { invoice, supplier, policy } = input;

  // 1 ── UNREGISTERED_SUPPLIER
  if (!supplier) {
    f.push({
      code: 'UNREGISTERED_SUPPLIER',
      severity: 'BLOCK',
      expected: 'a supplier registered in PAYEEPROOF',
      observed: 'no matching supplier record',
      detail:
        'This invoice could not be matched to a registered supplier. ' +
        'Register the supplier and bind its ML-DSA key before paying anything.',
    });
    return f; // nothing else is meaningful without a supplier
  }

  // 2 ── SUPPLIER_SUSPENDED
  if (supplier.status === 'SUSPENDED') {
    f.push({
      code: 'SUPPLIER_SUSPENDED',
      severity: 'BLOCK',
      expected: 'ACTIVE',
      observed: 'SUSPENDED',
      detail: `${supplier.legalName} is suspended. Payments are frozen until an administrator reactivates it.`,
    });
  }

  // 3 ── BENEFICIARY_MISMATCH  ← the headline finding
  if (!invoice.beneficiary) {
    f.push({
      code: 'BENEFICIARY_MISMATCH',
      severity: 'BLOCK',
      expected: supplier.payoutDestination,
      observed: 'no Stellar address found on the document',
      detail:
        'No payout address could be read from this invoice. PAYEEPROOF will not ' +
        'infer a destination.',
    });
  } else if (invoice.beneficiary !== supplier.payoutDestination) {
    f.push({
      code: 'BENEFICIARY_MISMATCH',
      severity: 'BLOCK',
      expected: supplier.payoutDestination,
      observed: invoice.beneficiary,
      detail:
        `This invoice asks to be paid to an address ${supplier.legalName} has never ` +
        'authorised. The registered payout address is unchanged and no signed ' +
        'destination change is pending. Paying this invoice would send funds to a ' +
        'third party.',
    });
  }

  // 4 ── AMOUNT_OVER_POLICY
  if (invoice.amountMinor === null) {
    f.push({
      code: 'AMOUNT_OVER_POLICY',
      severity: 'BLOCK',
      expected: `<= ${policy.maxAmountMinor}`,
      observed: 'no amount could be read',
      detail: 'The total payable could not be extracted from this document.',
    });
  } else if (invoice.amountMinor > policy.maxAmountMinor) {
    f.push({
      code: 'AMOUNT_OVER_POLICY',
      severity: 'BLOCK',
      expected: `<= ${policy.maxAmountMinor}`,
      observed: String(invoice.amountMinor),
      detail:
        `The invoice total exceeds the approved ceiling for ${supplier.legalName}. ` +
        'Raise the policy limit deliberately, or split the invoice.',
    });
  }

  // 5 ── CURRENCY_MISMATCH
  if (invoice.currency && !policy.allowedCurrencies.includes(invoice.currency)) {
    f.push({
      code: 'CURRENCY_MISMATCH',
      severity: 'BLOCK',
      expected: policy.allowedCurrencies.join(', '),
      observed: invoice.currency,
      detail: `${invoice.currency} is not a permitted settlement currency for this supplier.`,
    });
  }

  // 6 ── DUPLICATE_INVOICE
  if (input.duplicateOnChain || input.duplicateInDb) {
    f.push({
      code: 'DUPLICATE_INVOICE',
      severity: input.duplicateOnChain ? 'BLOCK' : 'WARN',
      expected: 'a first-time submission',
      observed: input.duplicateOnChain
        ? 'this invoice hash already exists on-chain'
        : 'an identical document was already uploaded',
      detail: input.duplicateOnChain
        ? 'The invoice registry already holds this exact invoice. It may already have been paid.'
        : 'The same file has been uploaded before. Confirm this is not a double submission.',
    });
  }

  // 7 ── DESTINATION_RECENTLY_CHANGED
  if (supplier.lastChangeAt) {
    const ageSecs = (input.now.getTime() - supplier.lastChangeAt.getTime()) / 1000;
    if (ageSecs < policy.cooldownSecs) {
      f.push({
        code: 'DESTINATION_RECENTLY_CHANGED',
        severity: 'WARN',
        expected: `no destination change within ${policy.cooldownSecs}s`,
        observed: `changed ${Math.round(ageSecs)}s ago`,
        detail:
          `${supplier.legalName}'s payout address was changed very recently. ` +
          'This is the classic shape of a compromised-supplier attack even when the ' +
          'change was properly signed. Confirm out of band before releasing funds.',
      });
    }
  }

  // bonus signal, INFO only
  if ((invoice.ambiguousAddresses?.length ?? 0) > 1) {
    f.push({
      code: 'BENEFICIARY_MISMATCH',
      severity: 'INFO',
      expected: 'exactly one payout address on the document',
      observed: `${invoice.ambiguousAddresses!.length} addresses found`,
      detail: 'This document contains more than one Stellar address. Extraction picked none automatically.',
    });
  }

  return f;
}

export function statusFromFindings(f: Finding[]): 'VERIFIED' | 'BLOCKED' {
  return f.some((x) => x.severity === 'BLOCK') ? 'BLOCKED' : 'VERIFIED';
}
```

> **Why `DESTINATION_RECENTLY_CHANGED` is WARN and not BLOCK.** A signed, approved
> destination change is legitimate by construction — blocking it would make the
> feature useless. But "supplier changed their bank details last week and now
> here's an urgent invoice" is the actual pattern in every real invoice-fraud case
> study. WARN + a forced typed confirmation is the honest control. Say this in the
> README; it shows you understand the problem rather than just the cryptography.

### B6.2 Tests — one per code, minimum

`services/api/test/fraud.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { screen, statusFromFindings } from '../src/services/fraud.js';

const GOOD = 'GDEMOGOOD'.padEnd(56, 'A');
const BAD  = 'GDEMOBAD'.padEnd(56, 'B');

const base = () => ({
  invoice: {
    id: 'i1', invoiceNumber: 'NW-1', amountMinor: 50_000_000_000n,
    currency: 'USDC', beneficiary: GOOD, docSha256: 'aa',
  },
  supplier: {
    supplierId: 's1', legalName: 'Northwind', status: 'ACTIVE' as const,
    payoutDestination: GOOD, lastChangeAt: null,
  },
  policy: { maxAmountMinor: 100_000_000_000n, allowedCurrencies: ['USDC'], cooldownSecs: 3600 },
  duplicateOnChain: false, duplicateInDb: false, now: new Date(),
});

describe('fraud engine', () => {
  it('passes a clean invoice', () => {
    const f = screen(base());
    expect(f.filter(x => x.severity === 'BLOCK')).toHaveLength(0);
    expect(statusFromFindings(f)).toBe('VERIFIED');
  });

  it('blocks a beneficiary mismatch', () => {
    const i = base(); i.invoice.beneficiary = BAD;
    const f = screen(i);
    expect(f[0].code).toBe('BENEFICIARY_MISMATCH');
    expect(f[0].severity).toBe('BLOCK');
    expect(f[0].expected).toBe(GOOD);
    expect(f[0].observed).toBe(BAD);
    expect(statusFromFindings(f)).toBe('BLOCKED');
  });

  it('blocks an unregistered supplier', () => {
    const i = base(); (i as any).supplier = null;
    expect(screen(i)[0].code).toBe('UNREGISTERED_SUPPLIER');
  });

  it('blocks a suspended supplier', () => {
    const i = base(); i.supplier.status = 'SUSPENDED';
    expect(screen(i).some(x => x.code === 'SUPPLIER_SUSPENDED')).toBe(true);
  });

  it('blocks over-policy amounts', () => {
    const i = base(); i.invoice.amountMinor = 200_000_000_000n;
    expect(screen(i).some(x => x.code === 'AMOUNT_OVER_POLICY')).toBe(true);
  });

  it('blocks a disallowed currency', () => {
    const i = base(); i.invoice.currency = 'EURC';
    expect(screen(i).some(x => x.code === 'CURRENCY_MISMATCH')).toBe(true);
  });

  it('blocks an on-chain duplicate, warns on a db duplicate', () => {
    const a = base(); a.duplicateOnChain = true;
    expect(screen(a).find(x => x.code === 'DUPLICATE_INVOICE')!.severity).toBe('BLOCK');
    const b = base(); b.duplicateInDb = true;
    expect(screen(b).find(x => x.code === 'DUPLICATE_INVOICE')!.severity).toBe('WARN');
  });

  it('warns on a recent destination change', () => {
    const i = base();
    i.supplier.lastChangeAt = new Date(Date.now() - 60_000);
    const f = screen(i);
    expect(f.find(x => x.code === 'DESTINATION_RECENTLY_CHANGED')!.severity).toBe('WARN');
    expect(statusFromFindings(f)).toBe('VERIFIED');  // warn does not block
  });
});
```

**Exit check B6:** `pnpm -F @payeeproof/api test` — all eight tests green.
→ **Gate B6 cleared.**

---

## Phase B7 — Screening wired to chain ⭐ (the BLOCK)

### B7.1 The screening worker

```ts
import { Worker } from 'bullmq';
import { screen, statusFromFindings } from '@payeeproof/api/src/services/fraud.js';
import { invoiceHashOf } from '@payeeproof/api/src/services/hashing.js';
import { registryRead, invoiceRead } from '@payeeproof/api/src/services/chain-read.js';

export const screeningWorker = new Worker('screening', async (job) => {
  const { invoiceId } = job.data as { invoiceId: string };
  const inv = await prisma.invoice.findUniqueOrThrow({
    where: { id: invoiceId }, include: { extraction: true },
  });

  // 1. resolve the supplier — by explicit id, else fuzzy on the extracted name
  const supplier = inv.supplierId
    ? await prisma.supplier.findUnique({ where: { supplierId: inv.supplierId } })
    : await matchSupplierByName(inv.extraction?.supplierNameRaw);

  // 2. read LIVE chain state, not our cached copy
  let onChainSupplier = null;
  if (supplier) {
    onChainSupplier = await registryRead.getSupplier(supplier.supplierId);
    // reconcile: the chain is authoritative
    if (onChainSupplier && onChainSupplier.payoutDestination !== supplier.payoutDestination) {
      await prisma.supplier.update({
        where: { id: supplier.id },
        data: {
          payoutDestination: onChainSupplier.payoutDestination,
          nonce: onChainSupplier.nonce,
          lastChangeAt: onChainSupplier.lastChangeAt,
        },
      });
      supplier.payoutDestination = onChainSupplier.payoutDestination;
      supplier.lastChangeAt = onChainSupplier.lastChangeAt;
    }
  }

  // 3. compute the invoice hash and check the chain for a duplicate
  let invoiceHash: string | null = null;
  let duplicateOnChain = false;
  if (supplier && inv.amountMinor && inv.beneficiary && inv.currency && inv.invoiceNumber) {
    invoiceHash = invoiceHashOf({
      supplierId: supplier.supplierId,
      invoiceNumber: inv.invoiceNumber,
      amountMinor: inv.amountMinor,
      currency: inv.currency,
      beneficiary: inv.beneficiary,
      dueDate: inv.dueDate ?? new Date(0),
    });
    duplicateOnChain = await invoiceRead.exists(invoiceHash);
  }

  const duplicateInDb = Boolean(
    await prisma.invoice.findFirst({
      where: { docSha256: inv.docSha256, id: { not: inv.id } },
    }),
  );

  // 4. screen
  const policy = await loadPolicy(supplier?.supplierId);
  const findings = screen({
    invoice: {
      id: inv.id, invoiceNumber: inv.invoiceNumber, amountMinor: inv.amountMinor,
      currency: inv.currency, beneficiary: inv.beneficiary, docSha256: inv.docSha256,
      ambiguousAddresses: (inv.extraction?.llmResponse as any)?.ambiguousAddresses,
    },
    supplier: supplier
      ? {
          supplierId: supplier.supplierId, legalName: supplier.legalName,
          status: supplier.status, payoutDestination: supplier.payoutDestination,
          lastChangeAt: supplier.lastChangeAt,
        }
      : null,
    policy, duplicateOnChain, duplicateInDb, now: new Date(),
  });

  // 5. persist
  await prisma.fraudFinding.deleteMany({ where: { invoiceDbId: inv.id } });
  await prisma.fraudFinding.createMany({
    data: findings.map((f) => ({ invoiceDbId: inv.id, ...f })),
  });

  const status = statusFromFindings(findings);
  await prisma.invoice.update({
    where: { id: inv.id },
    data: { status, invoiceHash, supplierDbId: supplier?.id, supplierId: supplier?.supplierId },
  });

  await audit(inv.id, 'system', 'invoice_screened', { findings, status });
  publish('invoice.screened', { invoiceId: inv.id, findings, status });
  if (status === 'BLOCKED') {
    const block = findings.find((f) => f.severity === 'BLOCK')!;
    publish('invoice.blocked', {
      invoiceId: inv.id, code: block.code,
      expected: block.expected, observed: block.observed,
    });
  }
  return { status, findings: findings.length };
}, { connection: redis, concurrency: 2 });
```

### B7.2 Hashing parity with Backend A

> ⚠️ **Already done.** Import `invoiceHashOf` from `@payeeproof/mldsa`. Also call
> `submit_invoice` before `evaluate`: see [`BACKEND-A-CHANGES.md`](BACKEND-A-CHANGES.md) section 1.

`invoiceHashOf` must produce the **same 32 bytes** as A's
`payeeproof_common::hashing::invoice_hash`. Same discipline as the ML-DSA parity:
print both, compare, commit the verified hex as a test fixture.

```ts
import { sha256 } from '@noble/hashes/sha2';
import { addressCommit } from '@payeeproof/mldsa';   // A's verified implementation

const SEP = Uint8Array.of(0x1f);

export function invoiceHashOf(p: {
  supplierId: string; invoiceNumber: string; amountMinor: bigint;
  currency: string; beneficiary: string; dueDate: Date;
}): string {
  const parts = [
    Buffer.from(p.supplierId, 'hex'),
    new TextEncoder().encode(p.invoiceNumber),
    SEP,
    beI128(p.amountMinor),
    symbolXdr(p.currency),          // must match Symbol::to_xdr on the Rust side
    SEP,
    addressCommit(p.beneficiary),
    beU64(BigInt(Math.floor(p.dueDate.getTime() / 1000))),
  ];
  const total = parts.reduce((n, x) => n + x.length, 0);
  const buf = new Uint8Array(total);
  let o = 0; for (const x of parts) { buf.set(x, o); o += x.length; }
  return Buffer.from(sha256(buf)).toString('hex');
}
```

> ⚠️ **`symbolXdr` is the risky one.** A's Rust code calls `currency.to_xdr(env)` on
> a `Symbol`, which serialises an `ScVal::Symbol`, not a bare UTF-8 string. Your TS
> equivalent is `xdr.ScVal.scvSymbol(currency).toXDR()`. **Do the print-and-compare
> ritual before you trust it.** If it will not line up in ten minutes, ask A to
> change the Rust side to append the symbol's raw bytes instead of its XDR — it is
> a one-line change in `common/src/hashing.rs` and it removes the whole class of
> problem. Agreeing on *plain bytes* beats agreeing on *XDR* every time.

### B7.3 The explicit screen route

```ts
app.post('/api/v1/invoices/:invoiceId/screen', async (req, reply) => {
  const { invoiceId } = req.params as { invoiceId: string };
  const job = await screeningQueue.add('screen', { invoiceId });
  await job.waitUntilFinished(extractionEvents, 30_000);
  const inv = await prisma.invoice.findUniqueOrThrow({
    where: { id: invoiceId }, include: { findings: true },
  });
  return ok(reply, { status: inv.status, findings: inv.findings });
});
```

### B7.4 The integration test that is the submission

`services/api/test/block.integration.test.ts`:

```ts
it('blocks the tampered invoice end to end', async () => {
  // 1. register Northwind with GOOD destination (on-chain)
  // 2. upload fixtures/invoices/northwind-clean.pdf    → VERIFIED
  // 3. upload fixtures/invoices/northwind-tampered.pdf → BLOCKED
  // 4. assert the finding
  const t = await getInvoice(tamperedId);
  expect(t.status).toBe('BLOCKED');
  const f = t.findings.find((x: any) => x.code === 'BENEFICIARY_MISMATCH');
  expect(f.severity).toBe('BLOCK');
  expect(f.expected).toBe(GOOD_DESTINATION);
  expect(f.observed).toBe(ATTACKER_DESTINATION);

  // 5. and the chain refuses too — simulate, do not submit
  const sim = await simulatePayment(tamperedId);
  expect(sim.error).toMatch(/Error\(Contract, #12\)/);
});
```

> Step 5 is deliberately a **simulation**, not a submission. Backend A's note
> applies: an `Err` return rolls back everything including the event, so the
> observable artefact of an on-chain block is a failing `simulateTransaction`
> carrying `Error(Contract, #12)`. It costs no fee, it is instant, and it is
> exactly what the UI shows the judge. Capture the raw simulation error string and
> surface it in the Fraud Center.

**Exit check B7:**
```bash
pnpm -F @payeeproof/api test block.integration
```
Green, with a recorded run. The tampered invoice is `BLOCKED`, the clean one is
`VERIFIED`, and the chain's refusal is captured.
→ **Gate B7 cleared. With A8 this is CP2 — the product works. Tell everyone.**

---

## Phase B8 — Smart-account auth assembly + submit

The browser holds a passkey. You hold the RPC. Neither holds the other's secret.

### B8.1 The split

| Step | Who |
|---|---|
| Build the invocation and simulate it | Backend B |
| Extract the `SorobanAuthorizationEntry` that needs the user's signature | Backend B |
| Sign that entry with the passkey | Frontend (Smart Account Kit) |
| Reassemble, set the fee, sign the envelope as fee source, submit, poll | Backend B |

### B8.2 Prepare

`services/api/src/services/auth-flow.ts`:

```ts
import {
  Contract, TransactionBuilder, Account, rpc, xdr, Keypair, nativeToScVal,
} from '@stellar/stellar-sdk';
import { server, NETWORK_PASSPHRASE, platformKeypair } from '../chain.js';

const BASE_FEE = '1000000';   // 0.1 XLM ceiling; simulation sets the real resource fee

/**
 * Build + simulate an invocation the user's smart account must authorise.
 * Returns the unsigned auth entries for the browser to sign.
 */
export async function prepareInvocation(params: {
  contractId: string;
  method: string;
  args: xdr.ScVal[];
  smartAccount: string;        // C... of the buyer
}) {
  const payer = platformKeypair();
  const src = await server.getAccount(payer.publicKey());

  const tx = new TransactionBuilder(new Account(src.accountId(), src.sequenceNumber()), {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(new Contract(params.contractId).call(params.method, ...params.args))
    .setTimeout(300)
    .build();

  const sim = await server.simulateTransaction(tx);

  if (rpc.Api.isSimulationError(sim)) {
    const code = sim.error.match(/Error\(Contract, #(\d+)\)/)?.[1];
    throw Object.assign(new Error(sim.error), { contractErrorCode: code ? Number(code) : null });
  }

  const authEntries = (sim.result?.auth ?? []).map((e) => e.toXDR('base64'));

  return {
    txXdr: tx.toXDR(),
    authEntries,
    minResourceFee: sim.minResourceFee,
    // the UI shows this so the user knows what they are approving
    summary: { contractId: params.contractId, method: params.method },
  };
}

/** Reassemble with the browser-signed auth entries, then submit. */
export async function submitSignedInvocation(params: {
  txXdr: string;
  signedAuthEntries: string[];
}): Promise<{ txHash: string; ledger: number }> {
  const payer = platformKeypair();

  const original = TransactionBuilder.fromXDR(params.txXdr, NETWORK_PASSPHRASE);
  const op = (original as any).operations[0];

  const signed = params.signedAuthEntries.map((x) =>
    xdr.SorobanAuthorizationEntry.fromXDR(x, 'base64'),
  );

  const src = await server.getAccount(payer.publicKey());
  const rebuilt = new TransactionBuilder(
    new Account(src.accountId(), src.sequenceNumber()),
    { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE },
  )
    .addOperation({ ...op, auth: signed } as any)
    .setTimeout(300)
    .build();

  const sim = await server.simulateTransaction(rebuilt);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);

  const prepared = rpc.assembleTransaction(rebuilt, sim).build();
  prepared.sign(payer);

  const sent = await server.sendTransaction(prepared);
  if (sent.status === 'ERROR') {
    throw new Error(`send failed: ${JSON.stringify(sent.errorResult)}`);
  }

  // poll
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    const got = await server.getTransaction(sent.hash);
    if (got.status === 'SUCCESS') {
      return { txHash: sent.hash, ledger: got.ledger! };
    }
    if (got.status === 'FAILED') {
      throw new Error(`tx failed: ${JSON.stringify(got.resultXdr)}`);
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
  throw new Error(`timed out waiting for ${sent.hash}`);
}
```

> **Three traps in this file, all of which cost an hour each if you hit them cold.**
>
> 1. **`getAccount` returns an `rpc.Api.GetAccountResponse`, not an `Account`.** Wrap
>    it as above, or `TransactionBuilder` silently builds with sequence `0` and the
>    submission fails with a `tx_bad_seq` that looks nothing like the real cause.
> 2. **You must re-simulate after injecting signed auth.** Soroban resource
>    footprints depend on the auth payload. `assembleTransaction` with a stale
>    simulation produces `tx_soroban_invalid` / resource-limit failures. Simulate →
>    inject → simulate → assemble → sign → send.
> 3. **The platform key signs the envelope; the passkey signs the auth entry.** Two
>    different signatures at two different layers. If you try to make the passkey
>    sign the envelope you will fail, because a `C...` smart account is not a
>    transaction source account.

### B8.3 The two routes that use it

> ⚠️ **Changed.** The passkey signs `execute_payment`, not `evaluate`: see
> [`BACKEND-A-CHANGES.md`](BACKEND-A-CHANGES.md) section 1.2.

```ts
// Step 1: the browser asks what it needs to sign
app.post('/api/v1/invoices/:invoiceId/approve/prepare', async (req, reply) => {
  const inv = await loadInvoiceOr404(req, reply); if (!inv) return;
  const { smartAccount } = req.body as { smartAccount: string };

  const prepared = await prepareInvocation({
    contractId: requireContract('payment_policy'),
    method: 'evaluate',
    args: evaluateArgs(inv),
    smartAccount,
  });
  return ok(reply, prepared);
});

// Step 2: the browser returns signed entries
app.post('/api/v1/invoices/:invoiceId/approve', async (req, reply) => {
  const body = ApproveInvoiceBody.extend({
    txXdr: z.string(), signedAuthEntries: z.array(z.string()),
  }).safeParse(req.body);
  if (!body.success) {
    return fail(reply, 422, 'VALIDATION_FAILED', 'Invalid body', body.error.flatten());
  }

  try {
    const { txHash, ledger } = await submitSignedInvocation(body.data);
    const verdict = await readVerdictFromTx(txHash);
    await prisma.invoice.update({
      where: { id: (req.params as any).invoiceId },
      data: { status: 'APPROVED', verdictId: verdict.verdictId },
    });
    await audit((req.params as any).invoiceId, body.data.smartAccount ?? 'unknown',
      'invoice_approved', { verdict }, txHash, ledger);
    publish('invoice.approved', { invoiceId: (req.params as any).invoiceId, verdictId: verdict.verdictId });
    return ok(reply, { verdictId: verdict.verdictId, status: 'APPROVED', txHash });
  } catch (e: any) {
    const code = CONTRACT_ERRORS[e.contractErrorCode] ?? 'CHAIN_ERROR';
    return fail(reply, 409, code, e.message);
  }
});
```

### B8.4 Fallback if passkeys fight you

If Smart Account Kit costs Frontend more than an hour, **do not let it block the
demo**. Add `DEMO_SIGNER_MODE=platform` which makes Backend B sign with
`PLATFORM_SECRET_KEY` as a plain `G...` approver. The flow, the contracts and the
guards are unchanged; only the approver type differs. Record it honestly in the
README as "passkey approval implemented; demo recorded with a platform key where
the WebAuthn flow needs a trusted origin." **A working demo with a documented
shortcut beats a broken demo with a pure architecture.**

**Exit check B8:** one passkey-signed invocation lands on testnet, tx hash
recorded. Or, documented fallback in place and working.
→ **Gate B8 cleared.**

---

## Phase B9 — MPP charge server + x402 ⟂

This is the "agents can pay us" story. Keep it to **one gated endpoint**.

### B9.1 What we sell

`GET /api/v1/agent/supplier-verification/:supplierId` returns a signed attestation:
*is this supplier registered, is its destination current, when did it last change.*
That is a genuinely useful thing for an autonomous procurement agent to buy before
it pays an invoice — which is exactly the market-fit story.

### B9.2 MPP charge mode (no facilitator needed)

```bash
pnpm -F @payeeproof/api add @stellar/mpp mppx
```

```ts
import { Mppx } from 'mppx';
import { Store } from '@stellar/mpp/charge/server';
import { env } from '../env.js';

const mppx = new Mppx({ secretKey: env.PLATFORM_SECRET_KEY! });

const charge = mppx.stellar.charge({
  recipient: env.MPP_RECIPIENT_PUBLIC_KEY!,     // G... that receives payment
  currency: 'USDC_SAC_TESTNET',
  network: 'stellar:testnet',
  store: Store.memory(),        // required for replay protection
});

export async function agentRoutes(app: FastifyInstance) {
  app.get('/api/v1/agent/catalog', async (_req, reply) =>
    ok(reply, {
      version: '1',
      services: [{
        id: 'supplier-verification',
        description: 'Signed attestation that a supplier is registered and its payout destination is current.',
        price: { amount: env.MPP_PRICE_USDC, currency: 'USDC', network: 'stellar:testnet' },
        protocols: ['stellar.mpp', 'stellar.x402'],
        endpoint: '/api/v1/agent/supplier-verification/{supplierId}',
      }],
    }));

  app.get('/api/v1/agent/supplier-verification/:supplierId', async (req, reply) => {
    const result = await charge({
      amount: env.MPP_PRICE_USDC,
      description: 'PAYEEPROOF supplier verification',
    });

    if (result.status === 402) {
      reply.headers(result.headers);
      return reply.status(402).send(result.body);
    }

    const attestation = await buildAttestation((req.params as any).supplierId);
    await prisma.agentPayment.create({
      data: {
        protocol: 'mpp',
        resource: 'supplier-verification',
        payer: result.payer ?? 'unknown',
        amountMinor: parseAmountToMinor(env.MPP_PRICE_USDC),
        txHash: result.txHash ?? null,
        receipt: result.receipt ?? null,
      },
    });
    return reply.send(result.withReceipt(attestation));
  });
}
```

> The exact `mppx` surface — constructor options, `charge()` return shape,
> `withReceipt` — must be read from `examples/charge-server.ts` and
> `examples/charge-client.ts` in the stellar-mpp-sdk repo, plus the Charge Guide at
> `developers.stellar.org/docs/build/agentic-payments/mpp/charge-guide`. The shape
> above is the documented pattern; **confirm the method names against the installed
> version before you debug anything else.**
>
> **Pull mode is the default**: the client builds and signs the transaction, the
> server validates the SAC transfer by simulation and broadcasts it. Set `feePayer`
> on the server to sponsor fees so the agent needs no XLM at all — that is the
> detail worth a sentence in the README.

### B9.3 x402 as the second protocol

x402 needs a facilitator; MPP charge mode does not. Both are live on Stellar
mainnet, so supporting both is a legitimate claim. For x402 use the OpenZeppelin
Relayer plugin:

```bash
X402_FACILITATOR_URL=https://channels.openzeppelin.com/x402/testnet
# API key from https://channels.openzeppelin.com/testnet/gen
```

The facilitator exposes `/verify`, `/settle` and `/supported`, targeting x402 v2.
If the key takes more than five minutes to obtain, **ship MPP only** and note x402
as implemented-pending-key. Do not block on a third-party signup.

### B9.4 The agent client (for the demo)

`scripts/agent-demo.mjs`:

```js
import { charge } from '@stellar/mpp/charge/client';
import { Keypair } from '@stellar/stellar-sdk';

const keypair = Keypair.fromSecret(process.env.AGENT_SECRET);
const res = await charge({
  keypair,
  mode: 'pull',
  onProgress: (s) => console.log('→', s),
}).fetch(`${process.env.API}/api/v1/agent/supplier-verification/${process.env.SUPPLIER_ID}`);

console.log(JSON.stringify(await res.json(), null, 2));
```

**Exit check B9:** the script hits a 402, pays 0.01 USDC on testnet, and prints the
attestation. Payment tx hash recorded.
→ **Gate B9 cleared.**

---

## Phase B10 — Prover service (UltraHonk) ⟂

> ⚠️ **The circuit's inputs are different now,** and the commitment is an output: see
> [`BACKEND-A-CHANGES.md`](BACKEND-A-CHANGES.md) section 1.6.

### B10.1 Keep proving out of the API process

Proof generation is CPU-heavy and will block the event loop. Run it in the worker,
behind the `proving` queue, never inline in a request.

```bash
pnpm -F @payeeproof/prover add @aztec/bb.js@0.87.0 @noir-lang/noir_js@1.0.0-beta.11
```

> Both pins are **exact**, for the reason in 00-CONTRACT §4: the on-chain verifier
> is audited against bb 0.87.0 and the circuit artefacts were compiled with nargo
> 1.0.0-beta.11. A mismatch produces a proof the deployed verifier rejects, with no
> useful error message. If proving works locally and verification fails on-chain,
> check the versions before you check the circuit.

### B10.2 The prover

`services/prover/src/prove.ts`:

```ts
import { Noir } from '@noir-lang/noir_js';
import { UltraHonkBackend } from '@aztec/bb.js';
import { readFile } from 'node:fs/promises';

let noir: Noir | null = null;
let backend: UltraHonkBackend | null = null;

async function init() {
  if (noir && backend) return { noir, backend };
  const circuit = JSON.parse(
    await readFile('contracts/circuits/artifacts/po_range.json', 'utf8'),
  );
  noir = new Noir(circuit);
  backend = new UltraHonkBackend(circuit.bytecode);
  return { noir, backend };
}

export async function provePoRange(input: {
  amount: bigint; blinding: bigint; commitment: string;
  poMin: bigint; poMax: bigint;
}) {
  const { noir, backend } = await init();
  const t0 = performance.now();

  const { witness } = await noir.execute({
    amount: input.amount.toString(),
    blinding: input.blinding.toString(),
    commitment: input.commitment,
    po_min: input.poMin.toString(),
    po_max: input.poMax.toString(),
  });

  // keccak transcript, non-ZK — must match the deployed Soroban verifier
  const { proof, publicInputs } = await backend.generateProof(witness, {
    keccak: true,
  });

  return {
    proofHex: Buffer.from(proof).toString('hex'),
    publicInputsHex: publicInputs.map((p) => p.replace(/^0x/, '')),
    ms: Math.round(performance.now() - t0),
  };
}
```

> **Check the `generateProof` options against the installed bb.js.** The flag that
> selects the keccak oracle hash has changed name across bb versions
> (`keccak: true`, `{ keccakZK: false }`, a separate `UltraHonkBackend` variant…).
> The invariant is what matters: the proof must use the **keccak transcript and the
> non-ZK UltraHonk flavour**, matching the CLI invocation Backend A used in A9.3
> (`-s ultra_honk --oracle_hash keccak`). Generate one proof, feed it to A's
> deployed verifier, and only then wire the rest.

### B10.3 Verify through the chain

```ts
export async function verifyOnChain(proofHex: string, publicInputsHex: string) {
  const prepared = await prepareInvocation({
    contractId: requireContract('po_range_verifier'),
    method: 'verify_proof',
    args: [
      nativeToScVal(Buffer.from(proofHex, 'hex'), { type: 'bytes' }),
      nativeToScVal(Buffer.from(publicInputsHex, 'hex'), { type: 'bytes' }),
    ],
    smartAccount: '',
  });
  // read-only: a successful simulation is proof enough, no need to submit
  return { verified: true, ...prepared.summary };
}
```

> Verification is a **read**. Simulate it and show the result; do not spend a
> transaction unless you want the hash for the README. One submitted verification
> for the record, then simulate for the rest.

**Exit check B10:** `provePoRange` produces a proof that A's deployed
`po_range_verifier` accepts. Timing logged (expect single-digit seconds in Node).
→ **Gate B10 cleared.**

---

## Phase B11 — Confidential token flows ⟂

> ⚠️ **Pay through `confidential_settlement`, and don't submit these invoices on-chain.**
> The code in B11.3 has the wrong arguments. A version that works is in
> [`BACKEND-A-CHANGES.md`](BACKEND-A-CHANGES.md) section 1.9.

**Cut this first if the clock is against you.** If you keep it, keep it narrow:
`register` → `deposit` → `confidential_transfer`, plus an auditor read.

### B11.1 Install

```bash
pnpm -F @payeeproof/api add "github:brozorec/stellar-confidential-token-sdk"
```

The `prepare` script compiles `dist/` on install, so a clean install takes a while.
Pin the commit in `package.json` once it works.

### B11.2 Versions that must line up

| Component | Pin |
|---|---|
| contracts | `stellar-confidential` 0.8.0 (stellar-contracts v0.8.0, `ddc327e`) |
| circuits + VKs | nargo `1.0.0-beta.11` |
| prover | `bb` / `@aztec/bb.js` **0.87.0 exact** |
| witness solver | `@noir-lang/noir_js` `1.0.0-beta.11` |
| on-chain verifier | `ultrahonk_soroban_verifier` 0.1.0, keccak transcript, non-ZK |

The SDK exposes `VERSIONS` and `versionMatrix(token)` — **log them at boot** so a
mismatch is visible in the console rather than as a failed proof at hour 26.

### B11.3 The flow

```ts
import {
  deriveSk, deriveKeys, skSigningMessage, addressToField,
  StateEngine, CircuitProver, VERSIONS,
} from 'stellar-confidential-token-sdk';

export async function registerConfidentialAccount(params: {
  account: string;         // C... or G...
  signMessage: (m: Uint8Array) => Promise<Uint8Array>;
}) {
  // 1. derive the confidential keys from a signature over a fixed message
  const msg = skSigningMessage(addressToField(params.account));
  const sig = await params.signMessage(msg);
  const sk = deriveSk(sig);
  const keys = deriveKeys(sk);

  // 2. register on-chain — one proof, single-use per account
  // 3. deposit: moves the underlying SEP-41 token in. No proof circuit needed
  //    for deposits, merges or spender revocations.
  // 4. merge: folds the pending deposit into the spendable balance
  return keys;
}
```

Order matters and is non-obvious: **register → deposit → merge → transfer →
withdraw**. A deposit that is never merged is not spendable, and the error you get
is "insufficient spendable balance" with a healthy-looking total. Budget a debug
cycle for this.

### B11.4 State retention — the one that bites

Testnet RPC `getEvents` serves roughly **7 days**. The SDK's `StateEngine`
reconstructs balances from events, so it must sync at least once per retention
period or incoming credits and `revoke_spender` openings are lost permanently.

For a 30-hour hackathon this cannot bite you — but **write the comment in the code
anyway**, because a code-quality judge reading `StateEngine.sync()` with no note
about retention will assume you did not know.

### B11.5 Honesty in the UI and README

Repeat A13.3's three statements verbatim in the product copy:

1. Amounts are hidden; **sender and recipient addresses stay public by design**.
2. This release's verifier accepts the **non-ZK UltraHonk** form, so we do not
   claim witness hiding.
3. The TypeScript SDK is **unaudited** and documents open gaps, including no
   on-chain verification-key identity check before proof submission. **Testnet only.**

Put these in a collapsible "What this does and does not hide" panel on the
confidential payment screen. Overclaiming privacy is the fastest way to lose a
knowledgeable judge's respect; stating the limits precisely gains it.

**Exit check B11:** a `register`, a `deposit`, a `merge` and one
`confidential_transfer` on testnet, four tx hashes, plus an auditor decrypt that
prints the hidden amount.
→ **Gate B11 cleared.**

---

## Phase B12 — CCTP attestation poller ⟂

### B12.1 Scope honestly

A full cross-chain demo needs a funded account on a second chain. If you have Base
Sepolia USDC, do the burn leg. **If you do not, implement the mint leg only and say
so** — "CCTP V2 mint path implemented against Circle's testnet attestation API;
the burn leg requires funds on a second chain and was not exercised" is an honest,
non-embarrassing README line.

### B12.2 The poller

```ts
const STELLAR_DOMAIN = 27;

export async function fetchAttestation(sourceTxHash: string) {
  // Stellar transaction hashes go in WITHOUT a 0x prefix.
  const url = `${env.CCTP_ATTESTATION_API}/v2/messages/${STELLAR_DOMAIN}` +
              `?transactionHash=${sourceTxHash}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`attestation api ${res.status}`);
  const body = await res.json();
  const m = body.messages?.[0];
  if (!m || m.status !== 'complete') return { state: 'pending' as const };
  return { state: 'complete' as const, message: m.message, attestation: m.attestation };
}
```

> Two documented gotchas, both of which look like bugs:
>
> 1. For Stellar-involved messages, the address fields inside `decodedMessage` and
>    `decodedMessageBody` come back **null**. Parse the raw hex `message` field
>    yourself; do not trust the decoded view.
> 2. The Stellar transaction hash is used **as-is, with no `0x` prefix**. Adding one
>    returns an empty result that looks like "the attestation is not ready".

### B12.3 Minting on Stellar

Call `mint_and_forward(message: Bytes, attestation: Bytes)` on the CctpForwarder
(`CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ` on testnet) through a
Soroban client: build, simulate, sign, submit via Stellar RPC. The invocation is
atomic — any failure reverts the whole thing.

```ts
app.post('/api/v1/treasury/cctp/mint', async (req, reply) => {
  const { message, attestation } = req.body as { message: string; attestation: string };
  const prepared = await prepareInvocation({
    contractId: EXTERNAL.cctp_forwarder,
    method: 'mint_and_forward',
    args: [
      nativeToScVal(Buffer.from(message.replace(/^0x/, ''), 'hex'), { type: 'bytes' }),
      nativeToScVal(Buffer.from(attestation.replace(/^0x/, ''), 'hex'), { type: 'bytes' }),
    ],
    smartAccount: '',
  });
  const { txHash } = await submitWithPlatformKey(prepared.txXdr);
  await prisma.treasuryEvent.create({
    data: { kind: 'cctp_mint', amountMinor: 0n, txHash, meta: { message } },
  });
  return ok(reply, { txHash });
});
```

### B12.4 The address rule, restated because it is unrecoverable

When routing CCTP USDC to a Stellar recipient, **both `mintRecipient` and
`destinationCaller` must be the CctpForwarder contract address**, converted to
32-byte hex. A `G...` or `M...` in either field leaves the funds stuck with **no
recovery path**. The real recipient goes in the hook data: bytes 0–23 zero, 24–27
version `0`, 28–31 the recipient strkey length, 32+ the strkey as UTF-8.

Write this as a comment above every line that constructs those fields. If anyone on
the team is about to run the burn leg on **mainnet**, stop them — this is testnet
work.

**Exit check B12:** a `mint_and_forward` tx hash, or a documented "mint path
implemented, burn leg not exercised" note in the README.
→ **Gate B12 cleared.**

---

## Phase B13 — Reconciliation + audit ⟂

### B13.1 Reconciliation

Three columns per invoice: what the **document** said, what the **registry** said,
what the **ledger** did.

```ts
app.get('/api/v1/reconciliation', async (req, reply) => {
  const { from, to } = req.query as { from?: string; to?: string };
  const invoices = await prisma.invoice.findMany({
    where: {
      createdAt: {
        gte: from ? new Date(from) : new Date(Date.now() - 7 * 864e5),
        lte: to ? new Date(to) : new Date(),
      },
    },
    include: { supplier: true, findings: true, extraction: true },
    orderBy: { createdAt: 'desc' },
  });

  const rows = invoices.map((i) => ({
    invoiceId: i.id,
    invoiceNumber: i.invoiceNumber,
    supplier: i.supplier?.legalName ?? '(unmatched)',
    documentSays: {
      amountMinor: i.amountMinor?.toString() ?? null,
      beneficiary: i.beneficiary,
      currency: i.currency,
    },
    registrySays: {
      destination: i.supplier?.payoutDestination ?? null,
      status: i.supplier?.status ?? null,
    },
    ledgerDid: {
      settled: i.status === 'SETTLED',
      amountMinor: i.settledAmount?.toString() ?? null,
      txHash: i.settlementTxHash,
    },
    status: i.status,
    blockingFindings: i.findings.filter((f) => f.severity === 'BLOCK').map((f) => f.code),
    matched:
      i.status === 'SETTLED' &&
      i.beneficiary === i.supplier?.payoutDestination &&
      i.amountMinor === i.settledAmount,
  }));

  return ok(reply, {
    rows,
    summary: {
      total: rows.length,
      settled: rows.filter((r) => r.ledgerDid.settled).length,
      blocked: rows.filter((r) => r.status === 'BLOCKED').length,
      valueProtectedMinor: invoices
        .filter((i) => i.status === 'BLOCKED')
        .reduce((n, i) => n + (i.amountMinor ?? 0n), 0n)
        .toString(),
    },
  });
});
```

> `valueProtectedMinor` is the number that goes on the dashboard tile and in the
> pitch: **"$5,000 of fraudulent payment prevented."** It is honest — it is the sum
> of blocked invoice totals — and it is the single most legible metric in the
> product. Make sure the frontend surfaces it.

### B13.2 Audit

```ts
export async function audit(
  invoiceDbId: string | null, actor: string, action: string,
  detail?: unknown, txHash?: string, ledger?: number,
) {
  await prisma.auditEntry.create({
    data: { invoiceDbId, actor, action, detail: detail as any, txHash, ledger },
  });
}
```

Call it on: upload, extraction complete, screening complete, block, destination
change requested, destination change approved, approval, payment, treasury move,
agent payment. Every row that has a `txHash` renders in the UI as an explorer link
— that is what makes the audit trail *verifiable* rather than merely *logged*.

**Exit check B13:** both endpoints return real rows for the demo invoices, and the
`valueProtectedMinor` is non-zero after the tampered invoice is blocked.
→ **Gate B13 cleared.**

---

## Phase B14 — `pnpm demo` + README + submission ⭐

**30 points of the 100 ride on this phase.** A judge clones the repo and runs one
command. Everything above is worthless if this fails.

### B14.1 `scripts/demo.sh`

> ⚠️ **Changed.** The platform key must be the contracts' admin: see
> [`BACKEND-A-CHANGES.md`](BACKEND-A-CHANGES.md) section 1.3.

```bash
#!/usr/bin/env bash
set -euo pipefail

say() { printf '\n\033[1;36m▸ %s\033[0m\n' "$1"; }

say "checking prerequisites"
command -v node >/dev/null   || { echo "node 22.12+ required"; exit 1; }
command -v docker >/dev/null || { echo "docker required"; exit 1; }
node -e 'const [a,b]=process.versions.node.split(".").map(Number);
         if(a<22||(a===22&&b<12)){console.error("node >= 22.12 required");process.exit(1)}'

say "starting postgres + redis"
docker compose up -d --wait

say "installing"
pnpm install --frozen-lockfile

say "environment"
[ -f .env ] || cp .env.example .env
if ! grep -q '^PLATFORM_SECRET_KEY=S' .env; then
  say "generating a funded testnet platform key"
  node scripts/bootstrap-keys.mjs >> .env
fi

say "database"
pnpm -F @payeeproof/api exec prisma migrate deploy
pnpm -F @payeeproof/api db:seed

say "chain: deploying any missing contracts (idempotent)"
bash contracts/scripts/deploy_all.sh
bash contracts/scripts/seed.sh

say "contract IDs"
jq '.ours' contracts/deployments/testnet.json

say "starting api + worker + web"
pnpm dev &
DEV_PID=$!
trap 'kill $DEV_PID 2>/dev/null || true' EXIT

say "waiting for the api"
for i in $(seq 1 60); do
  curl -sf localhost:3001/api/v1/health >/dev/null && break
  sleep 1
done

cat <<'BANNER'

  ███████████████████████████████████████████████████████
   PAYEEPROOF is running

   Web      http://localhost:3000
   API      http://localhost:3001/api/v1/health
   Explorer https://stellar.expert/explorer/testnet

   Demo:  open the web app → "Run demo" in the top bar
          or:  pnpm demo:script   (headless, prints tx hashes)
  ███████████████████████████████████████████████████████

BANNER

wait $DEV_PID
```

### B14.2 `scripts/demo-script.mjs` — the headless path

A judge may prefer a terminal. Give them a scripted run that prints every tx hash:

```js
// 1  register Northwind with its ML-DSA-65 key        → tx
// 2  upload the clean invoice, wait for VERIFIED
// 3  approve + pay                                    → tx
// 4  upload the tampered invoice, wait for BLOCKED
// 5  print the finding: expected vs observed
// 6  simulate payment → assert Error(Contract, #12)
// 7  sign a legitimate destination change (ML-DSA)    → tx
// 8  approve it                                       → tx
// 9  pay the now-valid invoice                        → tx
// 10 print the stale-verdict guard                    → Error(Contract, #16)
// Every step prints: step name, outcome, explorer URL.
```

### B14.3 `README.md` — the structure judges reward

```markdown
# PAYEEPROOF

> Stops invoice-fraud payments before the money moves.
> Stellar Testnet · Protocol 30 · Soroban · ML-DSA-65 post-quantum signatures

[one-paragraph pitch from 00-CONTRACT §17]

## What it does
[3 bullets, concrete]

## Who it's for
Finance and accounts-payable teams at companies paying suppliers in stablecoins.
Invoice fraud and business email compromise are the named problem. [one line of why]

## How to run

    git clone <repo> && cd payeeproof
    pnpm demo

Requires Node 22.12+, pnpm 9, Docker. Takes about 3 minutes on a cold clone.
Nothing else to configure — the script generates and funds a testnet key.

### Environment variables
[the full table from 00-CONTRACT §6, values redacted]

## Verify it on-chain
| Contract | Testnet ID |
|---|---|
[every ID from contracts/deployments/testnet.json]

| What | Transaction |
|---|---|
[every hash from contracts/deployments/txs.md, with explorer links]

## How it works
[architecture diagram + the TOCTOU paragraph from 00-CONTRACT §7]

## What's finished and what isn't
[BE HONEST. The rules allow labeled work-in-progress and judges penalise
 README/reality mismatch far harder than missing features.]

- ✅ ML-DSA-65 supplier authorization, verified on-chain
- ✅ AI invoice extraction, fraud screening, on-chain block
- ✅ Passkey smart-account approval, USDC settlement
- ✅ Stale-verdict (TOCTOU) guard
- ⚠️ Confidential payments: amounts hidden, addresses public by design; this
     release's verifier is the non-ZK UltraHonk form, so we do not claim witness
     hiding. The TypeScript SDK is unaudited. Testnet only.
- ⚠️ CCTP: mint path implemented; burn leg requires funds on a second chain and
     was not exercised.
- ⚠️ Oracle: SEP-40 adapter against Reflector. Pyth Pro is swappable behind the
     same interface but requires a subscription API key we do not have.
- ❌ Not built: multi-tenant auth, mainnet deployment, audited key custody.

## Licence
Apache-2.0
```

### B14.4 `AGENTS.md`

The submission rules allow "How to run" to live in an `AGENTS.md`, and an agentic
judge will read it. Keep it machine-friendly:

```markdown
# AGENTS.md

## Run
pnpm demo

## Health
curl -s localhost:3001/api/v1/health | jq

## Headless demo (prints transaction hashes)
pnpm demo:script

## Tests
pnpm test

## Contract IDs
contracts/deployments/testnet.json

## Transaction log
contracts/deployments/txs.md

## Architecture
docs/00-CONTRACT.md
```

### B14.5 Pre-submission sweep

```bash
# 1. no secrets in history
git log -p | grep -nE 'S[A-Z2-7]{55}|sk-ant-|api[_-]?key\s*[:=]\s*[A-Za-z0-9]' || echo "clean"

# 2. cold-clone test — the real one
cd /tmp && rm -rf payeeproof-cold && git clone <repo> payeeproof-cold
cd payeeproof-cold && pnpm demo

# 3. every README contract ID resolves
jq -r '.ours[]' contracts/deployments/testnet.json | grep -v TODO_ | while read id; do
  curl -s "https://stellar.expert/explorer/testnet/contract/$id" -o /dev/null -w "$id %{http_code}\n"
done

# 4. typecheck + tests
pnpm typecheck && pnpm test
```

### B14.6 Submit

On DoraHacks, create the BUIDL with:

- **Repo** — public, Apache-2.0
- **Live link** — the Vercel URL
- **Description** — lead with the ML-DSA-65 claim, then the fraud block, then the
  market. Name the four judging criteria's answers explicitly: what runs, what's
  new, who buys it, how the code is organised.
- **Contract IDs + tx hashes** — paste them into the description too, not only the
  README. Make verification one click.

**Submit at least two hours before 2026-12-29 20:00 UTC.** Not at 19:55.

**Exit check B14:** the cold-clone run works on a machine that never built this
project. BUIDL submitted, link in the channel.
→ **Gates B14, X3, X5 cleared. Stop building.**

---

## Appendix B1 — Debugging crib sheet

| Symptom | Cause | Fix |
|---|---|---|
| `maxRetriesPerRequest must be null` | ioredis default | set it to `null` on the BullMQ connection |
| `Do not know how to serialize a BigInt` | Prisma returns BigInt | add the `BigInt.prototype.toJSON` shim in `db.ts` |
| `tx_bad_seq` | `getAccount` result used directly | wrap in `new Account(id, seq)` |
| `tx_soroban_invalid` after injecting auth | stale simulation | re-simulate after injecting signed auth entries |
| `Error(Contract, #7)` on a destination change | nonce read from Postgres | read `get_nonce` from the chain immediately before signing |
| Host panic on `ml_dsa_65_verify`, no code | context or message mismatch | re-run the A5 parity test; confirm the 25-byte context on both sides |
| Signature rejected, lengths look right | signer did not apply the context | `mldsa65-wasm` `signer.sign(msg, ctx)` — the second arg is not optional for us |
| Amounts 100× wrong | 2-decimal assumption | `parseAmountToMinor` multiplies by 10^7, exactly once |
| Proof verifies in Node, fails on-chain | bb.js version or oracle hash | bb must be 0.87.0; keccak transcript, non-ZK |
| Confidential transfer: "insufficient spendable" with a healthy balance | deposit not merged | run `merge` after `deposit` |
| CCTP attestation always pending | `0x` prefix on the Stellar tx hash | pass the hash as-is |
| CCTP funds gone | `mintRecipient` was a `G...` | unrecoverable — always use the CctpForwarder address |
| LLM returns prose | model ignored the schema | strip the fence, and keep the regex backstop authoritative for addresses |

## Appendix B2 — What you owe the other two

**To Frontend, in priority order:**
1. B2 — every route live with fixtures. **This unblocks them entirely.**
2. `GET /config` with the `features` block, so UI unlocks itself as A deploys.
3. `packages/shared-types` — zod schemas and inferred types. Append-only.
4. The SSE-or-polling decision at X2, in writing.
5. The two demo invoice PDFs in `fixtures/invoices/`.

**To Backend A:**
1. A shout the moment a §9 ABI does not match reality.
2. The hashing parity result (B7.2) — especially if `symbolXdr` needs the Rust side
   to switch to raw bytes.
3. Tx hashes for `deployments/txs.md` as you generate them.

**To both:** you own `00-CONTRACT.md`'s integration checkpoints. Call CP0 through
CP6 out loud, on the clock, even when people are heads-down. **Especially** then.

---

**End of BACKEND-B-SERVICES.md.**
