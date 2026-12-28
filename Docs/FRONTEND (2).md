# PAYEEPROOF — FRONTEND

**Owner: Frontend. Read `00-CONTRACT.md` first.**

You own `apps/web/`. You do not touch `contracts/` or `services/`. You never read
`contracts/deployments/testnet.json` — **`GET /api/v1/config` is your only source of
chain truth.** If you need a contract ID, ask Backend B to expose it there.

Your job in one sentence: **make a judge see, in under four minutes, that this
product stopped a fraudulent payment.**

You are not blocked by anyone. Backend B's gate B2 gives you every route with
fixtures; until it lands you run on MSW. Build the real layout from hour zero —
**do not build placeholder pages you intend to redo.**

---

## Phase index

| Phase | Title | Gate | Est |
|---|---|---|---|
| F0 | Scaffold, theme, tokens | — | 30m |
| F1 | App shell, nav, header, toasts | F1 | 45m |
| F2 | API client, types, MSW mocks | F2 | 45m |
| F3 | Passkey onboarding (Smart Account Kit) | F3 | 70m |
| F4 | `/suppliers` + `/suppliers/[id]` | F4 | 70m |
| F5 | `/invoices` + upload + live extraction | F5 | 75m |
| F6 | **`/invoices/[id]` — the Fraud Center** | F6 | 80m |
| F7 | `/approvals` — passkey signing | F7 | 60m |
| F8 | Payment execution + settled state | F8 | 50m |
| F9 | Browser prover (COOP/COEP) + confidential | F9 | 65m |
| F10 | `/treasury`, `/agent`, `/reconciliation`, `/audit` | F10 | 80m |
| F11 | Demo mode + polish pass | F11 | 50m |

**Priority if the clock bites: F0 → F1 → F2 → F5 → F6 → F4 → F7 → F8 → F11.**
F6 is the money shot. F3 has a documented fallback (see B8.4) — **do not let
passkeys eat your evening.**

---

## Phase F0 — Scaffold, theme, tokens

### F0.1 Create

```bash
pnpm create next-app@latest apps/web --ts --tailwind --app --src-dir \
  --import-alias "@/*" --no-eslint
cd apps/web
pnpm add @payeeproof/shared-types@workspace:* @payeeproof/contract-clients@workspace:*
pnpm add @stellar/stellar-sdk@^17.4.0 smart-account-kit@^0.11.1
pnpm add @tanstack/react-query zustand clsx tailwind-merge lucide-react sonner
pnpm add class-variance-authority @radix-ui/react-dialog @radix-ui/react-dropdown-menu \
         @radix-ui/react-tabs @radix-ui/react-tooltip @radix-ui/react-progress \
         @radix-ui/react-accordion @radix-ui/react-slot
pnpm add -D msw @types/node
pnpm dlx shadcn@latest init
pnpm dlx shadcn@latest add button card badge table tabs dialog sheet input label \
  select textarea progress skeleton separator tooltip dropdown-menu alert accordion \
  scroll-area avatar
```

### F0.2 Design tokens — `src/app/globals.css`

One visual decision, made once: **this is a finance security console.** Dark,
dense, monospace for anything cryptographic, and exactly three semantic colours
that carry meaning.

```css
@layer base {
  :root {
    --background: 222 20% 7%;
    --foreground: 210 20% 96%;
    --card: 222 18% 10%;
    --card-foreground: 210 20% 96%;
    --muted: 222 14% 16%;
    --muted-foreground: 215 14% 62%;
    --border: 222 14% 18%;
    --input: 222 14% 18%;
    --ring: 199 89% 48%;

    --primary: 199 89% 48%;            /* action blue */
    --primary-foreground: 222 25% 8%;

    /* the only three semantic colours that mean anything */
    --verified: 152 60% 42%;           /* VERIFIED / SETTLED  */
    --blocked: 0 72% 55%;              /* BLOCKED / failure   */
    --warn: 38 92% 52%;                /* WARN / pending      */

    --radius: 0.625rem;
  }
}

@layer utilities {
  .mono { font-family: ui-monospace, "SF Mono", "JetBrains Mono", monospace;
          font-variant-ligatures: none; }
  .tnum { font-variant-numeric: tabular-nums; }
}
```

**Colour discipline, enforced in review:** green means *this was verified on-chain*.
Red means *this was blocked*. Amber means *a human must look*. Nothing else may use
those three hues — not a chart, not a hover state, not a logo. A judge scanning the
screen should be able to read the security state from colour alone.

### F0.3 Formatting helpers — `src/lib/format.ts`

Every amount and every hash goes through these. No ad-hoc formatting in components.

```ts
export const SCALE = 10_000_000n;   // 7 decimals, per 00-CONTRACT §7

/** "50000000000" → "5,000.00" */
export function formatAmount(minor: string | bigint | null, dp = 2): string {
  if (minor === null) return '—';
  const v = typeof minor === 'bigint' ? minor : BigInt(minor);
  const neg = v < 0n; const a = neg ? -v : v;
  const whole = (a / SCALE).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = (a % SCALE).toString().padStart(7, '0').slice(0, dp);
  return `${neg ? '-' : ''}${whole}${dp ? '.' + frac : ''}`;
}

export function formatMoney(minor: string | null, currency = 'USDC') {
  return minor === null ? '—' : `${formatAmount(minor)} ${currency}`;
}

/** G/C address → "GBBD47IF…FLA5". Never truncate in a copyable field. */
export function shortAddr(a: string | null, head = 8, tail = 4): string {
  if (!a) return '—';
  return a.length <= head + tail + 1 ? a : `${a.slice(0, head)}…${a.slice(-tail)}`;
}

/** hex32 → "abcd1234…ef90", per 00-CONTRACT §8.5 */
export function shortHash(h: string | null): string {
  if (!h) return '—';
  return h.length <= 12 ? h : `${h.slice(0, 8)}…${h.slice(-4)}`;
}

export function explorerTx(base: string, hash: string) {
  return `${base}/tx/${hash}`;
}
export function explorerContract(base: string, id: string) {
  return `${base}/contract/${id}`;
}
```

**Exit check F0:** `pnpm -F @payeeproof/web dev` serves a styled blank page on
:3000. Tokens resolve in dark mode.

---

## Phase F1 — App shell, nav, header, toasts

### F1.1 Layout anatomy

```
┌──────────────────────────────────────────────────────────────────────────┐
│ HEADER  h-14  sticky top-0  border-b                                     │
│ ┌────────────┐                        ┌───────────┐ ┌────────┐ ┌───────┐ │
│ │ PAYEEPROOF │                        │ Run demo  │ │Testnet │ │ C7F2… │ │
│ │  wordmark  │                        │  (ghost)  │ │ badge  │ │wallet │ │
│ └────────────┘                        └───────────┘ └────────┘ └───────┘ │
│   left                                            ────── right ───────── │
├──────────┬───────────────────────────────────────────────────────────────┤
│ SIDEBAR  │ MAIN                                                          │
│ w-60     │ px-8 py-6  max-w-[1400px]                                     │
│ border-r │                                                               │
│          │  ┌─────────────────────────────────────────────────────────┐  │
│ Overview │  │ PAGE HEADER: h1 + subtitle (left) · primary CTA (right) │  │
│ Suppliers│  └─────────────────────────────────────────────────────────┘  │
│ Invoices │                                                               │
│ Approvals│  page content                                                 │
│ ──────── │                                                               │
│ Treasury │                                                               │
│ Agents   │                                                               │
│ ──────── │                                                               │
│ Recon    │                                                               │
│ Audit    │                                                               │
│          │                                                               │
│ ──────── │                                                               │
│ [status] │  ← chain + api health dot, bottom of sidebar                  │
└──────────┴───────────────────────────────────────────────────────────────┘
```

**Button placement rules — applied on every page, no exceptions:**

| Position | What goes there |
|---|---|
| Header, far right | Wallet chip (passkey account). Always last. |
| Header, right of centre | `Testnet` badge, then `Run demo` ghost button |
| Page header, right | **Exactly one** primary CTA for that page |
| Card header, right | Secondary actions for that card (`Refresh`, `Export`, overflow `⋯`) |
| Card footer, right | Confirming action for that card (`Approve`, `Pay`) |
| Card footer, left | Destructive or cancelling action (`Suspend`, `Cancel`) |
| Table row, right-most cell | Row actions — icon buttons only, never text |
| Inside a red/amber banner | The action that resolves it, right-aligned in the banner |

Rationale: a judge's eye goes top-left → top-right → down. One primary CTA per page
means they never hunt for the next step.

### F1.2 `src/components/layout/AppShell.tsx`

```tsx
'use client';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { Toaster } from 'sonner';

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Header />
      <div className="flex">
        <Sidebar />
        <main className="flex-1 px-8 py-6">
          <div className="mx-auto w-full max-w-[1400px]">{children}</div>
        </main>
      </div>
      <Toaster theme="dark" position="bottom-right" richColors closeButton />
    </div>
  );
}
```

### F1.3 `src/components/layout/Sidebar.tsx`

Nav items are **feature-gated by `GET /config`**, so a section A has not deployed
yet renders disabled with a tooltip instead of 404-ing.

```tsx
const NAV = [
  { group: null, items: [
    { href: '/',            label: 'Overview',  icon: LayoutDashboard, feature: null },
  ]},
  { group: 'Payables', items: [
    { href: '/suppliers',   label: 'Suppliers', icon: Building2,  feature: null },
    { href: '/invoices',    label: 'Invoices',  icon: FileText,   feature: null },
    { href: '/approvals',   label: 'Approvals', icon: ShieldCheck, feature: null,
      badgeKey: 'pendingApprovals' },
  ]},
  { group: 'Treasury', items: [
    { href: '/treasury',    label: 'Treasury',  icon: Landmark,   feature: 'treasury' },
    { href: '/agent',       label: 'Agents',    icon: Bot,        feature: 'agentPayments' },
  ]},
  { group: 'Assurance', items: [
    { href: '/reconciliation', label: 'Reconciliation', icon: Scale, feature: null },
    { href: '/audit',          label: 'Audit trail',    icon: ScrollText, feature: null },
  ]},
];
```

Active item: `bg-muted text-foreground` with a 2px left accent bar in `--primary`.
Disabled item: `opacity-40 pointer-events-none`, with a Tooltip reading
*"Not deployed yet"*.

The `Approvals` badge shows the count of invoices in `VERIFIED` status — it is the
one number that tells a user there is work to do.

### F1.4 `src/components/layout/Header.tsx`

Right-to-left, because that is the order of importance:

1. **`WalletChip`** — `C7F2…9A1B` in `mono`, with a passkey icon. Click opens a
   dropdown: *Copy address*, *View on explorer*, *Disconnect*. Not connected →
   a `Connect with passkey` primary button in its place.
2. **`NetworkBadge`** — `Testnet` with a live dot: green when
   `/health.status === 'healthy'`, amber on `degraded`, red on unreachable.
   Tooltip shows the protocol version from `/config`.
3. **`Run demo`** — ghost button, opens the demo drawer (F11).

### F1.5 Status primitives — `src/components/ui/StatusBadge.tsx`

Every status in the app renders through **this one component**, so the colour
language stays consistent.

```tsx
const STATUS: Record<InvoiceStatus, { label: string; cls: string }> = {
  UPLOADED:          { label: 'Uploaded',   cls: 'bg-muted text-muted-foreground' },
  EXTRACTED:         { label: 'Extracted',  cls: 'bg-muted text-muted-foreground' },
  EXTRACTION_FAILED: { label: 'Extraction failed', cls: 'bg-[hsl(var(--blocked))]/15 text-[hsl(var(--blocked))]' },
  VERIFIED:          { label: 'Verified',   cls: 'bg-[hsl(var(--verified))]/15 text-[hsl(var(--verified))]' },
  BLOCKED:           { label: 'Blocked',    cls: 'bg-[hsl(var(--blocked))]/15 text-[hsl(var(--blocked))] ring-1 ring-[hsl(var(--blocked))]/40' },
  APPROVED:          { label: 'Approved',   cls: 'bg-[hsl(var(--primary))]/15 text-[hsl(var(--primary))]' },
  SETTLED:           { label: 'Settled',    cls: 'bg-[hsl(var(--verified))]/20 text-[hsl(var(--verified))]' },
  SETTLEMENT_FAILED: { label: 'Settlement failed', cls: 'bg-[hsl(var(--blocked))]/15 text-[hsl(var(--blocked))]' },
};
```

`BLOCKED` is the only status with a `ring` — it must be visually louder than
everything else on a list page.

### F1.6 Two components you will use everywhere

**`<CopyField value label mono />`** — renders a truncated value with a copy icon
on hover. Click copies the **full** value and fires a toast *"Address copied"*.
Used for every `G...`, `C...` and hash in the app. **Never let a user retype an
address.**

**`<TxLink hash />`** — `shortHash(hash)` in `mono`, with an external-link icon,
pointing at `config.network.explorerBase`. Renders `—` when the hash is null. This
component is how the judge verifies us; it appears on every settled row, every
audit entry, every approval.

**Exit check F1:** every route in the nav renders the shell with a page header.
Health dot is live. Wallet chip shows a connect button.
→ **Gate F1 cleared.**

---

## Phase F2 — API client, types, MSW mocks

### F2.1 Typed fetch — `src/lib/api.ts`

```ts
import type { ApiResponse } from '@payeeproof/shared-types';

const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

export class ApiError extends Error {
  constructor(public code: string, message: string, public details?: unknown,
              public status?: number) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'content-type': 'application/json' }),
      ...init?.headers,
    },
  });

  let body: ApiResponse<T>;
  try { body = await res.json(); }
  catch { throw new ApiError('BAD_RESPONSE', `${res.status} ${res.statusText}`, null, res.status); }

  if (!body.ok) {
    throw new ApiError(body.error.code, body.error.message, body.error.details, res.status);
  }
  return body.data;
}
```

### F2.2 Error copy map — `src/lib/errors.ts`

**Never render `error.message` to the user.** Map the code; fall back to a generic
line. The copy below is lifted verbatim from 00-CONTRACT §12 — do not reword it,
especially codes 12 and 16.

```ts
export const ERROR_COPY: Record<string, { title: string; body: string }> = {
  BENEFICIARY_MISMATCH: {
    title: 'Payment blocked',
    body: 'The invoice pays an address this supplier never authorised.',
  },
  VERDICT_STALE: {
    title: 'Re-approval required',
    body: 'The supplier\u2019s details changed after this invoice was approved.',
  },
  VERDICT_EXPIRED: { title: 'Approval expired', body: 'Screen this invoice again.' },
  SUPPLIER_SUSPENDED: { title: 'Supplier suspended', body: 'Payments to this supplier are frozen.' },
  SUPPLIER_NOT_FOUND: { title: 'Supplier not registered', body: 'Register the supplier before paying.' },
  INVALID_NONCE: { title: 'Replay detected', body: 'Refresh and try again.' },
  COOLDOWN_ACTIVE: { title: 'Changed too recently', body: 'The payout address changed within the cooldown window.' },
  AMOUNT_OVER_POLICY: { title: 'Over the limit', body: 'The amount exceeds the approved ceiling for this supplier.' },
  INVOICE_ALREADY_SETTLED: { title: 'Already paid', body: 'This invoice has been settled.' },
  DUPLICATE_INVOICE: { title: 'Duplicate', body: 'This invoice already exists.' },
  PROOF_INVALID: { title: 'Proof rejected', body: 'The zero-knowledge proof did not verify.' },
  ORACLE_STALE: { title: 'Price feed stale', body: 'Try again in a moment.' },
};

export function errorCopy(code: string) {
  return ERROR_COPY[code] ?? { title: 'Something went wrong', body: 'Please try again.' };
}
```

### F2.3 React Query hooks — `src/hooks/`

One hook per resource. Polling intervals matter for the demo feel:

```ts
export const useConfig = () =>
  useQuery({ queryKey: ['config'], queryFn: () => api<Config>('/config'), staleTime: Infinity });

export const useInvoices = (filters: InvoiceFilters = {}) =>
  useQuery({
    queryKey: ['invoices', filters],
    queryFn: () => api<Paged<Invoice>>(`/invoices?${qs(filters)}`),
    refetchInterval: 4000,
  });

export const useInvoice = (id: string) =>
  useQuery({
    queryKey: ['invoice', id],
    queryFn: () => api<InvoiceDetail>(`/invoices/${id}`),
    // poll fast while the pipeline is mid-flight, stop once it settles
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s && ['UPLOADED', 'EXTRACTED'].includes(s) ? 1500 : false;
    },
  });
```

> **Poll at 1.5s while extracting.** The whole point of the upload page is that the
> judge watches fields populate. A 5-second poll makes it feel broken; a 1.5s poll
> makes it feel alive. Switch to SSE only if Backend B confirms it at checkpoint X2
> — polling is the default and it is not a compromise at this scale.

### F2.4 MSW — `src/mocks/handlers.ts`

Mock **the demo**, not generic data. The fixtures mirror Backend B's §B2.2 so the
switch to live is invisible.

```ts
export const handlers = [
  http.get('*/api/v1/config', () => HttpResponse.json({ ok: true, data: CONFIG })),
  http.get('*/api/v1/invoices', () => HttpResponse.json({
    ok: true, data: { items: [INVOICE_TAMPERED, INVOICE_CLEAN], total: 2 },
  })),
  http.get('*/api/v1/invoices/:id', ({ params }) => HttpResponse.json({
    ok: true, data: params.id === INVOICE_TAMPERED.invoiceId
      ? { ...INVOICE_TAMPERED, findings: [FINDING_MISMATCH], extraction: EXTRACTION_TAMPERED }
      : { ...INVOICE_CLEAN, findings: [], extraction: EXTRACTION_CLEAN },
  })),
  // …one per route in 00-CONTRACT §10
];
```

Enable with `NEXT_PUBLIC_API_MOCK=true`. **Delete the flag's usage from components
entirely** — mocking happens in the service worker, never in a conditional inside a
component.

**Exit check F2:** with `NEXT_PUBLIC_API_MOCK=true`, every page renders real
content. With it `false` and Backend B's B2 live, the same pages render without a
single component change.
→ **Gate F2 cleared.**

---

## Phase F3 — Passkey onboarding (Smart Account Kit)

### F3.1 Config

```ts
import { SmartAccountKit, IndexedDBStorage } from 'smart-account-kit';

export const kit = new SmartAccountKit({
  rpcUrl: process.env.NEXT_PUBLIC_STELLAR_RPC_URL!,
  networkPassphrase: process.env.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE!,
  accountWasmHash: process.env.NEXT_PUBLIC_SMART_ACCOUNT_WASM_HASH!,
  webauthnVerifierAddress: process.env.NEXT_PUBLIC_WEBAUTHN_VERIFIER_ADDRESS!,
  storage: new IndexedDBStorage(),
});
```

Both values are already verified and in `.env.example`:

- `accountWasmHash` = `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1`
  (stellar-accounts v0.8.0)
- `webauthnVerifierAddress` = `CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`

### F3.2 The three things that break WebAuthn

1. **Origin must be secure.** `localhost` counts as secure, so dev is fine. A
   Vercel preview URL is fine. An IP address like `192.168.1.5:3000` is **not** —
   passkey creation silently fails. If you demo from another device, use the Vercel
   URL, not your laptop's LAN address.
2. **Node 22.12+** is required by the kit; the frontend inherits that from the
   workspace `engines` field.
3. **The kit is unaudited** and its README says so plainly. Put *Testnet · demo
   wallet* in the wallet dropdown so nobody mistakes it for custody.

### F3.3 Flow

```tsx
// On mount: silent restore
useEffect(() => {
  kit.connectWallet()
     .then((r) => r && setAccount(r.contractId))
     .catch(() => {/* no stored session; show the connect button */});
}, []);

// "Connect with passkey"
async function connect() {
  try {
    const r = await kit.connectWallet({ prompt: true });
    setAccount(r.contractId);
  } catch (e) {
    // first-time user: no passkey to select
    toast('No wallet found on this device', {
      description: 'Create one to approve payments.',
      action: { label: 'Create wallet', onClick: create },
    });
  }
}

// "Create wallet"
async function create() {
  const { contractId } = await kit.createWallet('PAYEEPROOF', 'buyer@payeeproof.demo', {
    autoSubmit: true,
  });
  setAccount(contractId);
  toast.success('Smart account created', { description: shortAddr(contractId) });
}
```

### F3.4 Where it lives in the UI

- **Header wallet chip** — connect / create / disconnect, as F1.4.
- **An onboarding card on `/`** when no account is connected:
  title *"Connect a passkey to approve payments"*, one line of body, and a single
  primary `Connect with passkey` button, centred in the card. Secondary ghost link
  below: *"What is a smart account?"* → a Dialog explaining C-addresses in three
  sentences.
- **Guarded actions.** Any button that needs the account (`Approve`, `Pay`,
  `Approve destination change`) is `disabled` with a Tooltip reading *"Connect a
  passkey first"*. **Disable, do not hide** — a judge needs to see the action exists.

### F3.5 The fallback — decide by checkpoint CP3

Backend B exposes `DEMO_SIGNER_MODE=platform`, which lets the server approve with a
plain `G...` key instead. If passkeys have cost you more than an hour:

- Flip the mode.
- Change the wallet chip to read `Demo signer (platform key)`.
- Add one line under it: *"Passkey approval is implemented; this run uses a platform
  key."*
- Tell Backend B so the README says the same thing.

**A working demo with an honest shortcut beats a broken demo with a pure
architecture.** Make this call early and without drama.

**Exit check F3:** a `C...` address appears in the header after creating a wallet,
survives a page refresh, and `Approve` buttons become enabled.
→ **Gate F3 cleared.**

---

# PAGE SPECIFICATIONS

The rest of this document is the page-by-page build. Each page specifies: route,
purpose, layout grid, component tree, **exact control placement**, states, and copy.

Build order: **F5 (invoices) → F6 (fraud center) → F4 (suppliers) → F7 → F8 → F10 → `/` last.**
The overview page is easiest to build once everything it summarises exists.

---

## Page 1 — `/` Overview

**Purpose:** the first thing a judge sees. It must answer "what does this do?" in
five seconds and offer one obvious next step.

### Layout

```
PAGE HEADER
  h1  "Overview"
  sub "Supplier payment security on Stellar"
                                              [ Upload invoice ]  ← primary CTA
──────────────────────────────────────────────────────────────────────────────
ROW 1 — four stat tiles, grid-cols-4 gap-4
┌──────────────┬──────────────┬──────────────┬──────────────┐
│ Value        │ Payments     │ Active       │ Awaiting     │
│ protected    │ blocked      │ suppliers    │ approval     │
│ $5,000.00    │ 1            │ 1            │ 1            │
│ ↑ green      │ ↑ red        │              │ ↑ amber if>0 │
└──────────────┴──────────────┴──────────────┴──────────────┘
ROW 2 — grid-cols-3 gap-4
┌───────────────────────────────────────────┬─────────────────────┐
│ CARD  "Recent invoices"      col-span-2   │ CARD "Protection"   │
│  header-right: [View all →] ghost         │  col-span-1         │
│  compact table, 5 rows                    │  ─────────────────  │
│  columns: Status · Supplier · Amount · ⋯  │  ML-DSA-65 ✓ live   │
│                                           │  On-chain policy ✓  │
│                                           │  Passkey approval ✓ │
│                                           │  ZK proofs ✓/—      │
│                                           │  Confidential ✓/—   │
│                                           │  each links to docs │
└───────────────────────────────────────────┴─────────────────────┘
ROW 3
┌──────────────────────────────────────────────────────────────────┐
│ CARD "How PAYEEPROOF protects a payment"                         │
│  horizontal 5-step flow, icons + one line each:                  │
│  Upload → Extract → Screen → Approve → Settle                    │
│  the Screen step is highlighted and reads                        │
│  "blocks any address the supplier never signed for"              │
└──────────────────────────────────────────────────────────────────┘
```

### Details

- **Stat tiles** read from `GET /reconciliation` → `summary`. `valueProtectedMinor`
  is the hero number — render it in `text-3xl tnum` with the green token. This is
  the number that goes in the pitch.
- **Protection card** reads `config.features`. A `false` feature renders greyed with
  `—` instead of `✓`. This is how A's deploy progress shows up for free.
- **Empty state** (no invoices yet): replace rows 1–2 with a single centred card —
  icon, *"No invoices yet"*, body *"Upload a supplier invoice to see the screening
  pipeline run."*, primary `Upload invoice`, ghost `Run the demo`.

### Controls

| Control | Where | Type |
|---|---|---|
| `Upload invoice` | page header, right | primary |
| `View all →` | "Recent invoices" card header, right | ghost, sm |
| Row click | anywhere on a row | navigates to `/invoices/[id]` |
| `Run the demo` | empty state only, under the primary | ghost |

---

## Page 2 — `/suppliers`

**Purpose:** the registry. Who are we allowed to pay, and where.

### Layout

```
PAGE HEADER
  h1  "Suppliers"
  sub "Registered payees and their authorised payout addresses"
                                            [ Register supplier ]  ← primary
──────────────────────────────────────────────────────────────────────────────
TOOLBAR  flex, border rounded-lg p-2
  [search input: "Search by name or tax ID"]   (flex-1)
  [Status ▾ All|Active|Pending|Suspended]      (w-40)
  spacer
  [⟳]  icon button, right                      (refresh)
──────────────────────────────────────────────────────────────────────────────
TABLE
┌────────┬───────────────┬─────────┬────────────────────┬──────────┬────────┐
│ Status │ Legal name    │ Tax ID  │ Payout destination │ Last     │        │
│        │               │         │                    │ changed  │        │
├────────┼───────────────┼─────────┼────────────────────┼──────────┼────────┤
│ ●Active│ Northwind     │GB-123…  │ GDEM…GOOD  [copy]  │ never    │  [⋯]  │
│        │ Components Ltd│         │ + key badge        │          │        │
└────────┴───────────────┴─────────┴────────────────────┴──────────┴────────┘
```

### Column details

- **Status** — `StatusBadge`, left-most so it is the first thing scanned.
- **Legal name** — bold; a `PQ` pill next to it when `mldsaPublicKey` is set, with
  a Tooltip: *"Payout address protected by an ML-DSA-65 post-quantum key."* A
  supplier **without** a key gets an amber `No key` pill — it is a real risk state
  and the UI should say so.
- **Payout destination** — `<CopyField mono>`. Truncated, copyable.
- **Last changed** — relative (`never`, `3m ago`). If within the cooldown window,
  render in amber with a Tooltip naming the cooldown.
- **Row actions `[⋯]`** — dropdown, right-most: *View details*, *Change payout
  address*, separator, *Suspend* (destructive, red text).

### `Register supplier` dialog

Primary CTA opens a Dialog, **not** a page. Fields top to bottom:

```
Legal name          [text]            required, min 2
Tax ID              [text]            required
Payout destination  [text, mono]      required, validated as G…/C… 56 chars
                    helper: "The only address PAYEEPROOF will ever pay."
─────────────────────────────────────────────────────────────────────
[ ] Generate an ML-DSA-65 key for this supplier   (checkbox, default ON)
    helper: "Demo only — the supplier would normally hold this key itself."
─────────────────────────────────────────────────────────────────────
                                        [Cancel]  [Register supplier]
                                         ghost      primary
```

Validation is **live on blur** for the address: invalid → red ring + *"Not a valid
Stellar address."* Submit is disabled until the address parses — do not let a user
submit a typo and discover it from a 422.

On success: close, toast *"Northwind Components Ltd registered"* with a `View` action,
and show the registration `TxLink` inside the toast description.

### States

- **Loading** — 5 skeleton rows, same column widths.
- **Empty** — centred in the table area: *"No suppliers yet"*, body *"Register the
  companies you pay. PAYEEPROOF will refuse to pay anyone else."*, primary
  `Register supplier`.
- **Error** — Alert with `errorCopy(code)` and a `Retry` button, right-aligned.

---

## Page 3 — `/suppliers/[supplierId]`

**Purpose:** the ML-DSA story. This is where a judge sees the post-quantum claim
made concrete.

### Layout

```
BREADCRUMB  Suppliers / Northwind Components Ltd
PAGE HEADER
  h1  "Northwind Components Ltd"   [●Active]  [PQ]
  sub "GB-1234567 · registered 28 Dec 2026"
                                       [ Change payout address ]  ← primary
──────────────────────────────────────────────────────────────────────────────
grid-cols-3 gap-6

┌──────────────────────────────────────────┬─────────────────────────────┐
│ CARD  "Authorised payout address"        │ CARD "Post-quantum key"     │
│  col-span-2                              │  col-span-1                 │
│  ──────────────────────────────────────  │  ─────────────────────────  │
│  GDEMOGOOD…FLA5           [copy][explorer]│  Scheme   ML-DSA-65        │
│  mono, text-lg                           │  Standard FIPS 204          │
│                                          │  Key size 1,952 bytes       │
│  Changed    never                        │  Sig size 3,309 bytes       │
│  Nonce      0                            │  Context  PAYEEPROOF-       │
│  Cooldown   1 hour                       │           DEST-CHANGE-V1    │
│                                          │  ─────────────────────────  │
│  ────────────────────────────────────    │  Verified on-chain by       │
│  footer-left:  [Suspend supplier]        │  Soroban's Protocol 30      │
│                 ghost, red text          │  ml_dsa_65_verify host      │
│  footer-right: [Change payout address]   │  function.                  │
│                 primary                  │  [What is this? →]          │
└──────────────────────────────────────────┴─────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────┐
│ CARD  "Destination change history"                                       │
│  header-right: [⟳]                                                       │
│  timeline, newest first:                                                 │
│   ● 28 Dec 19:42  Requested  GDEM…GOOD → GNEW…DEST   nonce 1   [tx]     │
│       "Signed with the supplier's ML-DSA-65 key"                         │
│   ● 28 Dec 19:43  Approved   by C7F2…9A1B (passkey)            [tx]     │
│  empty: "No changes. The payout address is the one registered."          │
└──────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────┐
│ CARD  "Invoices"  — compact table filtered to this supplier              │
└──────────────────────────────────────────────────────────────────────────┘
```

### `Change payout address` — a two-step Dialog

This is the demo's step 7–8. Make the two signatures visible as two distinct steps.

**Step 1 — Request (supplier side):**

```
  Title    "Change payout address"
  Body     "The supplier signs this change with its post-quantum key.
            PAYEEPROOF will not accept an address change without it."

  Current  GDEMOGOOD…FLA5          (mono, muted)
  New      [text, mono]            validated G…/C…
  Nonce    1                       (read-only, from chain)

  ┌─ collapsible: "What gets signed" ────────────────────────────┐
  │  87 bytes, mono, byte-grouped:                               │
  │  "PAYEEPROOF" ‖ 0x01 ‖ supplier_id ‖ dest_commit ‖ nonce ‖   │
  │  network_id                                                  │
  │  context: PAYEEPROOF-DEST-CHANGE-V1  (25 bytes)              │
  └──────────────────────────────────────────────────────────────┘

                              [Cancel]  [Sign with ML-DSA-65 key]
                               ghost      primary
```

While submitting: button → spinner + *"Signing and submitting…"*. On success the
dialog **does not close** — it advances to step 2.

**Step 2 — Approve (buyer side):**

```
  ✓  Signature verified on-chain          [tx link]
     "Soroban verified the ML-DSA-65 signature. The change is pending
      your approval."

  Old  GDEMOGOOD…FLA5
  New  GNEWDEST…X7Q2      ← highlighted in primary

  "Approving will make this the only address PAYEEPROOF pays for
   Northwind Components Ltd."

                              [Later]   [Approve with passkey]
                               ghost     primary
```

On approval: close, toast *"Payout address updated"*, invalidate the supplier query,
and the history timeline gains two entries.

> **The collapsible byte view is worth building.** It takes ten minutes and it is
> the single most convincing element in the product for a technical judge — it
> shows you know exactly what is signed, and it makes the 87-byte format from
> 00-CONTRACT §8.3 legible rather than a claim.

---

## Page 4 — `/invoices`

**Purpose:** the work queue, and the upload entry point.

### Layout

```
PAGE HEADER
  h1  "Invoices"
  sub "Uploaded documents and their screening status"
                                            [ Upload invoice ]  ← primary
──────────────────────────────────────────────────────────────────────────────
FILTER TABS  (Tabs component, left-aligned, above the table)
  [ All (12) ] [ Needs attention (1) ] [ Awaiting approval (1) ] [ Settled (9) ]
                                                            ↑ amber dot on the
                                                              "Needs attention"
                                                              tab when count > 0
──────────────────────────────────────────────────────────────────────────────
TABLE
┌────────────┬────────────┬───────────────┬──────────┬────────────┬─────────┐
│ Status     │ Invoice #  │ Supplier      │ Amount   │ Pays to    │ Uploaded│
├────────────┼────────────┼───────────────┼──────────┼────────────┼─────────┤
│ ●Blocked   │NW-2026-0481│ Northwind     │ 5,000.00 │GDEM…ACKR ⚠ │ 2m ago  │
│  (ring)    │            │ Components    │ USDC     │  red+icon  │         │
│ ●Verified  │NW-2026-0481│ Northwind     │ 5,000.00 │GDEM…GOOD   │ 4m ago  │
└────────────┴────────────┴───────────────┴──────────┴────────────┴─────────┘
```

### Column details

- **Amount** — `tnum`, right-aligned within the cell, currency on a second line in
  `text-xs text-muted-foreground`. Right-alignment matters: a finance person scans
  a column of numbers, and ragged amounts read as unprofessional.
- **Pays to** — `shortAddr`, `mono`. When the invoice is `BLOCKED` for
  `BENEFICIARY_MISMATCH`, render in the red token with an `AlertTriangle` icon.
  **This is the one place a list page shows the actual fraud**, and it makes the
  blocked row self-explanatory at a glance.
- **Row click** → `/invoices/[id]`. No action column; the detail page holds the
  actions.

### `Upload invoice` dialog

```
  Title  "Upload invoice"

  ┌──────────────────────────────────────────────────┐
  │   ⬆  Drop a PDF or image here                    │   ← dropzone
  │      or click to browse                          │     border-dashed
  │      PDF, PNG, JPG · up to 20 MB                 │     h-40
  └──────────────────────────────────────────────────┘

  Supplier (optional)  [Select ▾]
    helper: "Leave blank and PAYEEPROOF will match the supplier
             from the document."

                                     [Cancel]  [Upload and screen]
                                      ghost      primary
```

On drop: filename chip with size and a `×` to clear. On submit: close the dialog
immediately and **navigate straight to `/invoices/[id]`** so the user watches the
pipeline run. Do not keep them on the list page waiting.

### States

- **Loading** — 6 skeleton rows.
- **Empty** — *"No invoices yet"* + primary `Upload invoice` + ghost
  *"Use a sample invoice"* which uploads `fixtures/invoices/northwind-clean.pdf`
  from the public folder. **Build the sample button** — it removes all friction from
  a judge trying the product.
- **Needs attention tab, empty** — green check, *"Nothing needs attention."*

---

## Page 5 — `/invoices/[invoiceId]` ⭐ THE FRAUD CENTER

**This page wins or loses the hackathon.** It is where the judge sees a fraudulent
payment stopped. Spend your polish budget here.

### Layout — blocked state

```
BREADCRUMB  Invoices / NW-2026-0481
PAGE HEADER
  h1  "NW-2026-0481"   [●Blocked]
  sub "Northwind Components Ltd · uploaded 2 minutes ago"
                                                   [ Pay invoice ]  ← DISABLED
──────────────────────────────────────────────────────────────────────────────
╔══════════════════════════════════════════════════════════════════════════╗
║ ⛔  PAYMENT BLOCKED                                    [Resolve →]        ║
║                                                                           ║
║  This invoice asks to be paid to an address Northwind Components Ltd      ║
║  has never authorised.                                                    ║
║                                                                           ║
║  ┌─────────────────────────────┬─────────────────────────────┐           ║
║  │ REGISTRY SAYS               │ THIS INVOICE SAYS           │           ║
║  │ (authorised)                │ (observed)                  │           ║
║  │                             │                             │           ║
║  │ GDEMOGOODDESTINATION…FLA5   │ GDEMOATTACKERDEST…X7Q2      │           ║
║  │ mono · green border         │ mono · red border           │           ║
║  │ [copy]                      │ [copy]                      │           ║
║  └─────────────────────────────┴─────────────────────────────┘           ║
║                                                                           ║
║  No signed destination change is pending. Paying this invoice would       ║
║  send 5,000.00 USDC to a third party.                                     ║
║                                                                           ║
║  ┌─ The chain refuses it too ────────────────────────────────┐ collapsed ║
║  │  simulateTransaction → Error(Contract, #12)               │           ║
║  │  BeneficiaryMismatch                                      │           ║
║  │  settlement.execute_payment re-reads the registry and      │           ║
║  │  rejects any beneficiary that is not the supplier's        │           ║
║  │  current authorised destination.                           │           ║
║  │  mono, text-xs, bg-black/40                                │           ║
║  └────────────────────────────────────────────────────────────┘          ║
╚══════════════════════════════════════════════════════════════════════════╝
  border-2 red · bg red/8 · the loudest element on the page

grid-cols-3 gap-6

┌────────────────────────────────────┬────────────────────────────────────┐
│ CARD "Extracted fields" col-span-2 │ CARD "Document"      col-span-1    │
│  header-right: [engine badge]      │  header-right: [Download]          │
│   "hybrid · 94% confidence"        │  ────────────────────────────────  │
│  ────────────────────────────────  │  PDF preview, aspect-[3/4]         │
│  Invoice #    NW-2026-0481         │  object embed or page-1 image      │
│  Supplier     Northwind Compo…     │  ────────────────────────────────  │
│  Amount       5,000.00 USDC        │  SHA-256                           │
│  Currency     USDC                 │  aa11bb22…ef90  [copy]             │
│  Pays to      GDEM…X7Q2  ⚠ red     │  "This hash is committed on-chain  │
│  Due          28 Jan 2027          │   with the invoice."               │
│  ────────────────────────────────  │                                    │
│  [Re-screen]  ghost, footer-right  │                                    │
└────────────────────────────────────┴────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────┐
│ CARD  "All findings"                                                     │
│  one row per finding:                                                    │
│   ⛔ BLOCK · Beneficiary mismatch        expected ▸ observed    [detail▾] │
│   ⚠ WARN  · Destination recently changed …                               │
│   ℹ INFO  · Two addresses on document    …                               │
└──────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────┐
│ CARD  "Timeline"                                                         │
│   ● 19:40:02  Uploaded            northwind-…-REVISED.pdf                │
│   ● 19:40:04  Text extracted      pymupdf · 1,284 chars                  │
│   ● 19:40:07  Fields extracted    hybrid · 94%                           │
│   ● 19:40:08  Screened            1 blocking finding        [tx if any]  │
│   each row: time (mono, muted) · label · detail · optional TxLink         │
└──────────────────────────────────────────────────────────────────────────┘
```

### Layout — verified state

Same page, the red banner replaced by a slim green one:

```
╭──────────────────────────────────────────────────────────────────────────╮
│ ✓  Verified · pays the authorised address                                │
│    GDEMOGOODDESTINATION…FLA5 matches the registry.  [View supplier →]    │
╰──────────────────────────────────────────────────────────────────────────╯
```

…and the page header's `Pay invoice` becomes **enabled** (if `APPROVED`) or is
joined by `Approve` (if `VERIFIED`).

### Layout — settled state

Green banner becomes:

```
╭──────────────────────────────────────────────────────────────────────────╮
│ ✓  Settled · 5,000.00 USDC paid to GDEMOGOOD…FLA5                        │
│    Transaction a7f3…9c21  [View on Stellar Expert →]                     │
╰──────────────────────────────────────────────────────────────────────────╯
```

Page header CTA is replaced by a ghost `Download receipt`.

### Live extraction state (status `UPLOADED` / `EXTRACTED`)

While the pipeline runs, the "Extracted fields" card shows **the fields filling in**,
not a spinner over the whole page:

```
┌────────────────────────────────────────────────────┐
│ CARD "Extracted fields"                            │
│  ┌──────────────────────────────────────────────┐  │
│  │ ▓▓▓▓▓▓▓▓▓░░░░░░░  Reading the document…      │  │  ← Progress
│  └──────────────────────────────────────────────┘  │
│  Invoice #    NW-2026-0481     ✓  (fades in)       │
│  Supplier     Northwind Com…   ✓                   │
│  Amount       ░░░░░░░ skeleton                     │
│  Pays to      ░░░░░░░ skeleton                     │
└────────────────────────────────────────────────────┘
```

Progress label follows the SSE/poll `step`: *"Reading the document…"* (ocr) →
*"Understanding the fields…"* (llm) → *"Checking against the registry…"* (screen).

> **This is the second-best moment in the demo after the block.** Fields appearing
> one by one reads as intelligence; a single spinner reads as a loading bug. Poll at
> 1.5s, animate each field in with a 150ms fade, and show the engine badge the
> moment it is known.

### Controls — exact placement

| Control | Where | State rules |
|---|---|---|
| `Pay invoice` | page header, right | primary. Disabled when `BLOCKED` (tooltip: *"Resolve the blocking finding first."*), when not `APPROVED`, or when no wallet |
| `Approve` | page header, right, left of Pay | shown only when `VERIFIED` |
| `Resolve →` | inside the red banner, top-right | ghost on red. Opens the resolve sheet |
| `Download` | Document card header, right | icon + label, ghost sm |
| `Re-screen` | Extracted fields card footer, right | ghost. Always available |
| `[detail ▾]` | each findings row, right | expands the `detail` sentence |
| `View supplier →` | green banner, right | ghost link |
| The chain-refusal block | inside the red banner, collapsed by default | Accordion |

### The `Resolve →` sheet

Slides from the right, `w-[480px]`. Three options, each a card:

```
  "How do you want to resolve this?"

  ┌────────────────────────────────────────────────────────┐
  │ ① The supplier genuinely changed its address           │
  │   The supplier must sign the change with its ML-DSA-65 │
  │   key, then you approve it with your passkey.          │
  │                        [Start destination change →]    │
  └────────────────────────────────────────────────────────┘
  ┌────────────────────────────────────────────────────────┐
  │ ② This invoice is fraudulent                           │
  │   Reject it and keep the record for the audit trail.   │
  │                                   [Reject invoice]     │ ghost, red
  └────────────────────────────────────────────────────────┘
  ┌────────────────────────────────────────────────────────┐
  │ ③ The address was read incorrectly                     │
  │   Re-run extraction and screening on this document.    │
  │                                      [Re-screen]       │ ghost
  └────────────────────────────────────────────────────────┘
```

Option ① deep-links to `/suppliers/[id]` with the change dialog pre-opened and the
invoice's beneficiary pre-filled as the proposed new address. **That is the demo's
step 7 and it should be one click from the block.**

---

## Page 6 — `/approvals`

**Purpose:** the buyer's queue. Where the passkey gets used.

### Layout

```
PAGE HEADER
  h1  "Approvals"
  sub "Invoices verified against the registry and waiting for your signature"
                                        [ Approve selected (2) ]  ← primary,
                                          shown only when rows are selected
──────────────────────────────────────────────────────────────────────────────
TABLE  with a leading checkbox column
┌───┬────────────┬───────────────┬──────────┬────────────┬──────────────────┐
│ ☐ │ Invoice #  │ Supplier      │ Amount   │ Pays to    │                  │
├───┼────────────┼───────────────┼──────────┼────────────┼──────────────────┤
│ ☑ │NW-2026-0481│ Northwind     │ 5,000.00 │GDEM…GOOD ✓ │ [Approve]  [View]│
│   │            │  ⚠ addr changed│  USDC    │            │  primary sm ghost│
└───┴────────────┴───────────────┴──────────┴────────────┴──────────────────┘
```

- A row whose supplier has a `DESTINATION_RECENTLY_CHANGED` warning shows an amber
  sub-label under the supplier name: *"payout address changed 4 minutes ago"*.
  Approving it requires the typed confirmation below.
- Row actions sit in the right-most cell: `Approve` (primary, sm) then `View`
  (ghost, sm). Primary first — left to right is the expected order of intent.

### The approve dialog

```
  Title  "Approve payment"

  Supplier    Northwind Components Ltd
  Amount      5,000.00 USDC
  Pays to     GDEMOGOODDESTINATION…FLA5    ✓ matches the registry
              mono, green

  ┌─ What you are signing ───────────────────────────────────┐
  │  payment_policy.evaluate                                 │
  │  C...POLICY                                              │
  │  Your passkey authorises an on-chain policy evaluation   │
  │  that binds this decision to the supplier's current      │
  │  registry state.                                         │
  └──────────────────────────────────────────────────────────┘

  ── only when the WARN is present ─────────────────────────────
  ⚠  This supplier's payout address changed 4 minutes ago.
     Confirm you have verified this out of band.
     Type APPROVE to continue:  [____________]
  ──────────────────────────────────────────────────────────────

                                   [Cancel]  [Approve with passkey]
                                    ghost      primary, disabled until
                                               the typed text matches
```

**The typed confirmation is not friction for its own sake.** Supplier-compromise
fraud works precisely because approvals are reflexive. Making the warned case cost
six keystrokes is the correct product answer and it is worth one sentence in the
README.

### Signing flow and its states

```
idle        [Approve with passkey]
            ↓ click
preparing   [⟳ Preparing…]                  POST /approve/prepare
            ↓
signing     [⟳ Waiting for your passkey…]   kit.signAuthEntry — OS prompt visible
            ↓
submitting  [⟳ Submitting to Stellar…]      POST /approve
            ↓
done        dialog closes · toast "Approved" with a TxLink
```

Never leave the button in a bare spinner. Each label tells the user which system
they are waiting on — and when the OS passkey sheet appears, the label already
explains it.

On a chain error: keep the dialog open, render an Alert inside it with
`errorCopy(code)`, and leave the button enabled for a retry. A closed dialog with a
toast loses the context the user needs.

---

## Page 7 — `/treasury`

**Purpose:** Blend yield and CCTP inbound. Supporting cast, not the lead.

### Layout

```
PAGE HEADER
  h1  "Treasury"
  sub "Operating balance, DeFi yield and cross-chain inbound"
                                                [ Supply to Blend ]  ← primary
──────────────────────────────────────────────────────────────────────────────
ROW 1  grid-cols-3
┌──────────────────┬──────────────────┬──────────────────┐
│ Operating balance│ Supplied to Blend│ Current APY      │
│ 12,450.00 USDC   │ 8,000.00 USDC    │ 4.2%             │
│ [Fund on testnet]│ [Withdraw]       │ via Blend v2.1   │
│  ghost sm        │  ghost sm        │                  │
└──────────────────┴──────────────────┴──────────────────┘

ROW 2  grid-cols-2
┌───────────────────────────────────┬───────────────────────────────────┐
│ CARD "Blend position"             │ CARD "Cross-chain inbound (CCTP)" │
│  pool  CCEB…HGF   [explorer]      │  ───────────────────────────────  │
│  supplied / earned / b-token      │  [Source tx hash   ] [Check]      │
│  footer-right: [Supply][Withdraw] │   mono input          primary sm  │
│                primary  ghost     │  ───────────────────────────────  │
│                                   │  state: pending ⟳ / complete ✓    │
│                                   │  footer-right: [Mint on Stellar]  │
│                                   │   enabled only when attestation   │
│                                   │   is complete                     │
└───────────────────────────────────┴───────────────────────────────────┘

ROW 3
┌──────────────────────────────────────────────────────────────────────────┐
│ CARD "Treasury activity" — table: kind · amount · when · tx              │
└──────────────────────────────────────────────────────────────────────────┘
```

### CCTP card — a warning the UI must carry

Under the mint button, permanently visible, not in a tooltip:

> ⓘ CCTP routes to Stellar through the CctpForwarder contract. The mint recipient
> and destination caller must both be the forwarder address — a user address there
> makes the funds unrecoverable. PAYEEPROOF sets these for you.

This is defensive documentation. A judge who knows CCTP will specifically look for
whether you understood this, and a judge who does not will read it as competence.

---

## Page 8 — `/agent`

**Purpose:** the x402/MPP story. One gated endpoint, demonstrated live.

### Layout

```
PAGE HEADER
  h1  "Agent payments"
  sub "Autonomous agents pay per request for verified supplier data"
──────────────────────────────────────────────────────────────────────────────
grid-cols-2 gap-6

┌─────────────────────────────────────┬─────────────────────────────────────┐
│ CARD "Service catalog"              │ CARD "Try it"                       │
│  ─────────────────────────────────  │  ─────────────────────────────────  │
│  supplier-verification              │  Supplier  [Select ▾]               │
│  "Signed attestation that a         │  Protocol  (•) MPP charge           │
│   supplier is registered and its    │            ( ) x402                 │
│   payout destination is current."   │  ─────────────────────────────────  │
│                                     │  footer-right:                      │
│  Price     0.01 USDC per request    │        [Run agent request]  primary │
│  Protocols stellar.mpp · stellar.x402│                                    │
│  Endpoint  /api/v1/agent/…          │  ─────────────────────────────────  │
│  [Copy manifest]  ghost, footer-left│  TERMINAL  bg-black/60 mono text-xs │
│                                     │  → GET /agent/supplier-verification │
│                                     │  ← 402 Payment Required             │
│                                     │     price 0.01 USDC                 │
│                                     │  → signing SAC transfer…            │
│                                     │  ← 200 OK   tx a7f3…9c21  [link]    │
│                                     │  { "registered": true, … }          │
└─────────────────────────────────────┴─────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────┐
│ CARD "Agent payments received" — table: protocol · payer · amount · tx    │
└──────────────────────────────────────────────────────────────────────────┘
```

**The terminal panel is the whole page.** Stream the request lifecycle line by line
with a 300ms stagger — `402` in amber, `200` in green, the tx hash as a `TxLink`.
Watching an agent hit a paywall, pay, and get through is instantly legible in a way
that a JSON blob is not.

---

## Page 9 — `/reconciliation`

**Purpose:** three-way match. Document vs registry vs ledger.

### Layout

```
PAGE HEADER
  h1  "Reconciliation"
  sub "What the document said, what the registry said, what the ledger did"
                            [date range ▾]        [ Export CSV ]  ← ghost
──────────────────────────────────────────────────────────────────────────────
ROW 1  grid-cols-4   — stat tiles
  Invoices 12 · Settled 9 · Blocked 1 · Value protected $5,000.00 (green)
──────────────────────────────────────────────────────────────────────────────
TABLE  — grouped headers, this is the point of the page
┌──────────┬──────────────────────────┬──────────────────┬─────────────────┬───┐
│          │   DOCUMENT SAID          │  REGISTRY SAID   │  LEDGER DID     │   │
│ Invoice  ├────────────┬─────────────┼─────────┬────────┼────────┬────────┤ ✓ │
│          │ Amount     │ Pays to     │ Dest.   │ Status │ Amount │ Tx     │   │
├──────────┼────────────┼─────────────┼─────────┼────────┼────────┼────────┼───┤
│NW-…-0481 │ 5,000.00   │GDEM…GOOD    │GDEM…GOOD│ Active │5,000.00│a7f3…✓ │ ✓ │
│NW-…-0481 │ 5,000.00   │GDEM…ACKR 🔴 │GDEM…GOOD│ Active │   —    │   —    │ ⛔│
└──────────┴────────────┴─────────────┴─────────┴────────┴────────┴────────┴───┘
```

The right-most column is a single match glyph: `✓` green when settled and all three
agree, `⛔` red when blocked, `⟳` amber when in flight. **A finance reviewer reads
that column first and nothing else** — make it 40px wide and unmissable.

Mismatched cells get a red left border so the eye lands on the disagreement without
reading the values.

---

## Page 10 — `/audit`

**Purpose:** the verifiable trail. Every action, every transaction hash.

### Layout

```
PAGE HEADER
  h1  "Audit trail"
  sub "Every action taken, with its on-chain transaction where one exists"
                      [Action ▾]  [Invoice ▾]        [ Export JSON ]  ← ghost
──────────────────────────────────────────────────────────────────────────────
TIMELINE  (not a table — chronology is the point)
  ┌────────────────────────────────────────────────────────────────────────┐
  │ ● 28 Dec 19:43:11   destination_change_approved                        │
  │   actor C7F2…9A1B (passkey)   invoice —   ledger 65,934,601            │
  │   GDEM…GOOD → GNEW…X7Q2                              [tx a7f3…9c21 ↗] │
  ├────────────────────────────────────────────────────────────────────────┤
  │ ● 28 Dec 19:42:48   destination_change_requested                       │
  │   actor system (supplier ML-DSA-65 signature)                          │
  │   nonce 1 · signature 3,309 bytes                    [tx 4b21…ff03 ↗] │
  ├────────────────────────────────────────────────────────────────────────┤
  │ ● 28 Dec 19:40:08   invoice_screened                                   │
  │   actor system   invoice NW-2026-0481                                  │
  │   1 blocking finding: BENEFICIARY_MISMATCH                             │
  └────────────────────────────────────────────────────────────────────────┘
```

Rows with a `txHash` get a `TxLink` right-aligned; rows without get nothing (no
placeholder dash — absence is information). Group by day with a sticky date header.

**Exit check for F4–F10:** every page renders against the live API with real data,
every amount uses `formatAmount`, every address uses `CopyField`, every hash uses
`TxLink`.
→ **Gates F4–F8, F10 cleared.**

---

## Phase F9 — Browser prover (COOP/COEP) + confidential payment

This phase is **optional and cuttable**, but it is the only place the frontend does
real cryptography, so it is worth doing if F6 and F7 are solid.

### F9.1 The headers that make or break it

bb.js's WebAssembly prover needs `SharedArrayBuffer`, which browsers only expose on
a **cross-origin-isolated** page. That means both headers, on every document
response:

```js
// apps/web/next.config.mjs
const bbHeaders = [
  { key: 'Cross-Origin-Opener-Policy',   value: 'same-origin' },
  { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
];

export default {
  async headers() {
    return [
      // Scope the headers to the proving route ONLY.
      { source: '/invoices/:id/prove', headers: bbHeaders },
      { source: '/bb/:path*',          headers: bbHeaders },
    ];
  },
};
```

> **Do not apply COOP/COEP site-wide.** `require-corp` blocks every cross-origin
> subresource that does not opt in with CORP/CORS headers — which in practice means
> your explorer link previews, any CDN font, and most third-party images stop
> loading. Scope it to the proving route and serve the prover in an isolated
> surface. If you need proving inside the invoice page, put it in an `<iframe>`
> pointing at `/invoices/[id]/prove` rather than isolating the whole app.

Verify isolation at runtime before you even try to prove:

```ts
if (!crossOriginIsolated) {
  throw new Error(
    'Page is not cross-origin isolated — COOP/COEP headers are missing. ' +
    'Proof generation requires SharedArrayBuffer.',
  );
}
```

Render that as a clear UI state, not a console error: an amber card reading
*"Proof generation unavailable on this page"* with a `Open prover →` link to the
isolated route. A judge who sees a crash assumes broken; a judge who sees an
explained constraint assumes competent.

### F9.2 Serving bb.js's browser bundle

The SDK requires bb.js's `dest/browser/` directory served **intact** at a stable
public path, registered with the backend loader.

```bash
# apps/web/scripts/copy-bb.sh — run in prebuild
mkdir -p public/bb
cp -R node_modules/@aztec/bb.js/dest/browser/* public/bb/
```

```json
{ "scripts": { "prebuild": "bash scripts/copy-bb.sh", "predev": "bash scripts/copy-bb.sh" } }
```

```ts
import { setUltraHonkBackendLoader } from 'stellar-confidential-token-sdk';

setUltraHonkBackendLoader(async () => {
  const mod = await import(/* webpackIgnore: true */ '/bb/index.js');
  return mod;
});
```

Copy the directory, do not cherry-pick files — the loader resolves its `.wasm`
siblings by relative path and a missing one fails at prove time, not load time.

### F9.3 The confidential payment UI

On `/invoices/[id]`, when `config.features.confidential` is true, the `Pay invoice`
button becomes a split control:

```
   [ Pay invoice ▾ ]
       ├ Pay publicly        — amount visible on the ledger
       └ Pay confidentially  — amount hidden, counterparties visible
```

Choosing confidential opens a dialog with the proving flow:

```
  Title  "Pay confidentially"

  Amount   5,000.00 USDC      ← will be hidden on-chain
  To       GDEMOGOOD…FLA5     ← will be visible on-chain

  ┌─ progress ───────────────────────────────────────────────┐
  │  ✓ Confidential account registered                       │
  │  ✓ Balance deposited and merged                          │
  │  ⟳ Generating zero-knowledge proof…        12s           │
  │  ○ Submitting transfer                                   │
  └──────────────────────────────────────────────────────────┘

  ┌─ What this hides, and what it does not ──────────── [▾] ─┐
  │  Hidden:   the transfer amount and both balances         │
  │  Visible:  the sender and recipient addresses, by design │
  │            — this is a compliance choice, not a gap      │
  │  Proof:    UltraHonk, keccak transcript. This release's   │
  │            verifier accepts the non-zero-knowledge form,  │
  │            so we do not claim witness hiding.             │
  │  Status:   the client SDK is unaudited. Testnet only.     │
  └──────────────────────────────────────────────────────────┘

                                  [Cancel]  [Pay confidentially]
```

> **That collapsible panel is mandatory, not decoration.** The three statements come
> straight from Backend A's A13.3 and Backend B's B11.5 and they must appear
> identically in the UI and the README. Overclaiming privacy is the fastest way to
> lose a cryptography-literate judge; stating the limits precisely is the fastest
> way to earn them.

Proving takes seconds in a browser. Show a **live elapsed counter**, not an
indeterminate bar — a number that is moving reads as working, a bar that is not
filling reads as hung.

### F9.4 Order of operations, which is not obvious

`register → deposit → merge → transfer → withdraw`. A deposit that is never merged
is not spendable and the error reads "insufficient spendable balance" while the
total balance looks healthy. The progress list above deliberately shows *"deposited
and merged"* as one completed step so the user never sees a half state.

**Exit check F9:** a proof generated in the browser on the isolated route, accepted
by the on-chain verifier. The disclosure panel renders.
→ **Gate F9 cleared.**

---

## Phase F10 — remaining pages

Covered by the specifications for pages 7–10 above. Build in this order:
`/reconciliation` → `/treasury` → `/audit` → `/agent`. Reconciliation first because
its `valueProtectedMinor` feeds the overview tiles.

**Exit check F10:** all four render with live data.
→ **Gate F10 cleared.**

---

## Phase F11 — Demo mode + polish pass

### F11.1 The demo drawer

`Run demo` in the header opens a right-hand Sheet, `w-[420px]`, that walks the
judge through the script from 00-CONTRACT §16 — **one step at a time, with a single
button each**.

```
  "Guided demo"
  "One invoice. One attack. One prevented payment."

  ① Register the supplier                        ✓ done
     Northwind Components Ltd + ML-DSA-65 key     [tx a7f3…↗]

  ② Upload the legitimate invoice                ✓ done
     NW-2026-0481 · 5,000.00 USDC

  ③ Upload the tampered invoice                   ← current
     Same invoice, attacker's payout address
                                    [ Run step ③ ]   ← primary, full width

  ④ Watch it get blocked                          ○
  ⑤ Supplier signs a legitimate change            ○
  ⑥ Approve with your passkey                     ○
  ⑦ Pay the now-valid invoice                     ○

  ─────────────────────────────────────────────────
  [Reset demo]  ghost, red text, bottom-left
```

Each `Run step` navigates to the page where the step happens and triggers it, so
the judge **sees the real product**, not a scripted animation. Steps complete from
real API state, not from local flags — reload the page mid-demo and the drawer is
still correct.

> **Build this even if you build nothing else in F11.** A judge with 185 projects to
> score will not read your README to work out what to click. The drawer is the
> difference between "I saw the fraud block" and "I could not figure out how to use
> it."

### F11.2 Polish checklist — one hour, in this order

1. **Every number** goes through `formatAmount`. Grep for `toLocaleString` and
   `.toFixed(` and remove them.
2. **Every address** is a `CopyField`. Grep for raw `{address}` in JSX.
3. **Every tx hash** is a `TxLink`. No bare hashes anywhere.
4. **Loading states** — no page shows a bare spinner. Skeletons that match the final
   layout's shape and column widths.
5. **Empty states** — every table and list has one, with an action.
6. **Error states** — every query failure renders `errorCopy(code)`, never a raw
   message or a stack.
7. **Disabled buttons** always carry a Tooltip saying why.
8. **Focus rings** visible on every interactive element — tab through the whole app
   once.
9. **The red banner** is the loudest thing on the fraud page. Check it on a 13-inch
   screen, which is what a judge will use.
10. **Title tags** — `PAYEEPROOF · Invoices` etc. A judge with twelve tabs open
    should be able to find yours.

### F11.3 Deploy to Vercel

```bash
vercel --prod
```

Environment variables to set in the Vercel dashboard — **public values only**:

```
NEXT_PUBLIC_API_URL                     https://<api-host>/
NEXT_PUBLIC_STELLAR_RPC_URL             https://soroban-testnet.stellar.org
NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE  Test SDF Network ; September 2015
NEXT_PUBLIC_SMART_ACCOUNT_WASM_HASH     c514d35e…04b9e1
NEXT_PUBLIC_WEBAUTHN_VERIFIER_ADDRESS   CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F
NEXT_PUBLIC_EXPLORER_BASE               https://stellar.expert/explorer/testnet
NEXT_PUBLIC_API_MOCK                    false
```

**No `S...` key, no API key, no database URL ever goes into a `NEXT_PUBLIC_` var or
the Vercel project for `apps/web`.** If the frontend appears to need one, the
architecture is wrong — the call belongs in Backend B.

> **Passkeys need a secure origin.** The Vercel URL qualifies; your laptop's LAN IP
> does not. If you demo from a phone or a second machine, use the deployed URL.
> Test the passkey flow on the Vercel domain **before** CP5, not during the demo —
> WebAuthn is bound to the relying-party origin, and a passkey created on
> `localhost` will not be offered on `payeeproof.vercel.app`. Create a fresh wallet
> on the deployed origin as part of the dry run.

**Exit check F11:** the deployed URL loads, the demo drawer completes all seven
steps against live testnet, and a fresh passkey can be created on the Vercel origin.
→ **Gate F11 cleared.**

---

## Appendix F1 — Component inventory

Build these once, in `src/components/`, and use them everywhere. If a page needs a
variant, extend the component rather than copying it.

| Component | Path | Used on |
|---|---|---|
| `AppShell` | `layout/AppShell.tsx` | every page |
| `Header` / `Sidebar` | `layout/` | every page |
| `PageHeader` | `layout/PageHeader.tsx` | every page — h1, subtitle, CTA slot |
| `WalletChip` | `wallet/WalletChip.tsx` | header |
| `NetworkBadge` | `layout/NetworkBadge.tsx` | header |
| `StatusBadge` | `ui/StatusBadge.tsx` | invoices, suppliers, approvals |
| `CopyField` | `ui/CopyField.tsx` | every address and hash |
| `TxLink` | `ui/TxLink.tsx` | every transaction reference |
| `StatTile` | `ui/StatTile.tsx` | overview, treasury, reconciliation |
| `EmptyState` | `ui/EmptyState.tsx` | every table |
| `ErrorState` | `ui/ErrorState.tsx` | every query boundary |
| `DataTable` | `ui/DataTable.tsx` | suppliers, invoices, approvals, recon |
| `MismatchPanel` | `fraud/MismatchPanel.tsx` | **the fraud center** — expected vs observed |
| `FindingRow` | `fraud/FindingRow.tsx` | fraud center |
| `BlockBanner` | `fraud/BlockBanner.tsx` | fraud center |
| `VerifiedBanner` | `fraud/VerifiedBanner.tsx` | fraud center |
| `ExtractionCard` | `invoice/ExtractionCard.tsx` | fraud center |
| `DocumentCard` | `invoice/DocumentCard.tsx` | fraud center |
| `Timeline` | `ui/Timeline.tsx` | fraud center, supplier detail, audit |
| `SignatureBytes` | `crypto/SignatureBytes.tsx` | supplier detail — the 87-byte view |
| `ApproveDialog` | `approvals/ApproveDialog.tsx` | approvals, fraud center |
| `DestChangeDialog` | `suppliers/DestChangeDialog.tsx` | supplier detail, resolve sheet |
| `ResolveSheet` | `fraud/ResolveSheet.tsx` | fraud center |
| `DemoDrawer` | `demo/DemoDrawer.tsx` | header |
| `AgentTerminal` | `agent/AgentTerminal.tsx` | agent page |
| `DisclosurePanel` | `confidential/DisclosurePanel.tsx` | confidential dialog |

`MismatchPanel` is the highest-value component in the app. Build it early, make it
beautiful, and reuse it in the reconciliation table's mismatched cells.

---

## Appendix F2 — What you need from the others, and when

**From Backend B, blocking:**

| What | Needed by | Gate |
|---|---|---|
| Every route returning typed fixtures | **immediately** — you are blocked without it | B2 |
| `GET /config` with the `features` block | F1 (nav gating) | B1 |
| `packages/shared-types` zod schemas | F2 | B2 |
| The two demo invoice PDFs in `public/samples/` | F4 (sample button) | B5 |
| SSE-or-polling decision | F5 | X2 |
| `DEMO_SIGNER_MODE` fallback flag | F3 contingency | B8 |

**From Backend A:** nothing directly. If you catch yourself importing
`contracts/deployments/testnet.json`, stop — route it through `GET /config`.

**What you owe them:**

- A shout the moment a route's shape does not match 00-CONTRACT §10. Do not
  work around it silently; a frontend patch over a contract mismatch becomes
  everyone's bug at hour 26.
- Screenshots of the fraud center at CP2 — Backend B needs them for the README and
  the BUIDL description.
- The Vercel URL by CP5 so it goes in the submission.

---

## Appendix F3 — Debugging crib sheet

| Symptom | Cause | Fix |
|---|---|---|
| Passkey prompt never appears | insecure origin | use `localhost` or the Vercel URL, never a LAN IP |
| Passkey works locally, not deployed | WebAuthn is origin-bound | create a fresh wallet on the deployed origin |
| `crossOriginIsolated === false` | COOP/COEP missing | check `next.config.mjs` headers scope the proving route |
| Images and fonts break after adding COEP | `require-corp` blocks non-opted subresources | scope the headers to the proving route only |
| `SharedArrayBuffer is not defined` | same as above | same as above |
| bb.js fails at prove time, loads fine | partial `dest/browser/` copy | copy the whole directory |
| Amounts 10,000,000× off | treated minor units as whole | always `formatAmount`, never raw |
| `Cannot mix BigInt and other types` | arithmetic on a wire string | wrap in `BigInt()` first |
| Fields never populate on upload | poll interval too slow or stopped | `refetchInterval` must stay on while `UPLOADED`/`EXTRACTED` |
| Approve button disabled with no reason | missing wallet, or status not `VERIFIED` | every disabled button needs its Tooltip |
| Stale data after a mutation | query not invalidated | invalidate `['invoice', id]` and `['invoices']` |
| CORS failures against the API | Fastify origin config | Backend B's `cors({ origin: true })` |

---

## Appendix F4 — The four-minute demo path

Memorise this. It is what you are building toward, and it is the order you should
test in after every significant change.

1. Land on `/` — stat tiles, protection card. **"This is a payment security console."**
2. Header → `Connect with passkey` → a `C...` appears. **"Real smart account."**
3. `/suppliers` → Northwind, with the `PQ` pill. **"Post-quantum key bound to the payout address."**
4. `/invoices` → `Upload invoice` → the clean PDF → watch fields populate → green
   `Verified` banner. **"AI extraction, screened against the registry."**
5. `Upload invoice` again → the tampered PDF → **the red block banner, expected vs
   observed side by side.** Expand *"The chain refuses it too"* → `Error(Contract,
   #12)`. **This is the moment. Let it sit for a beat.**
6. `Resolve →` → option ① → the supplier signs with ML-DSA-65 → expand the 87-byte
   view → submit → tx hash. **"Only the supplier's post-quantum key can move the address."**
7. Approve with the passkey → tx hash.
8. Back to the invoice → now `Verified` → `Pay invoice` → `Settled` + explorer link.
9. `/reconciliation` → three-way match, `Value protected $5,000.00`.

Steps 1–9 in under four minutes, no dead ends, no console errors, every hash
clickable. **If a step needs explaining out loud, the UI is not finished.**

---

**End of FRONTEND.md.**
