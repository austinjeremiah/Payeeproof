import { delay, http, HttpResponse } from 'msw';
import config from '@data/config.json';
import health from '@data/health.json';
import catalog from '@data/agent-catalog.json';
import agent from '@data/agent.json';
import walletJson from '@data/wallet.json';
import demoJson from '@data/demo.json';
import { env } from '@/lib/env';
import { createState, MockDb, MockError, type Scenario } from './db';

const KEY = 'payeeproof.mock-db.2'; // raise the number when the State shape changes
const save = (s: unknown) => { try { sessionStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or blocked: keep going in memory */ } };
function load() {
  try { const raw = sessionStorage.getItem(KEY); if (raw) return JSON.parse(raw) as ReturnType<typeof createState>; } catch { /* start fresh */ }
  return createState(env.mockScenario as Scenario);
}
export const db = new MockDb(load(), save);

/** Roughly one Stellar testnet round trip, so the button labels are readable. */
const CHAIN = 800;
const u = (p: string) => `*/api/v1${p}`;
type Args = { params: Record<string, string>; request: Request; url: URL };
const json = async (r: Request) => (await r.json().catch(() => ({}))) as Record<string, string & number & boolean>;

/** Wrap a handler in the `{ ok, data }` envelope and turn MockError into the error envelope. */
function route(method: 'get' | 'post', path: string, fn: (a: Args) => unknown, ms = 120, status = 200) {
  return http[method](u(path), async ({ params, request }) => {
    await delay(ms);
    const requestId = crypto.randomUUID();
    try { return HttpResponse.json({ ok: true, data: await fn({ params: params as Record<string, string>, request, url: new URL(request.url) }), meta: { requestId, tookMs: ms } } as object, { status }); }
    catch (e) {
      const m = e instanceof MockError ? e : new MockError(500, 'INTERNAL', String(e));
      return HttpResponse.json({ ok: false, error: { code: m.code, message: m.message, details: m.details }, meta: { requestId } }, { status: m.status });
    }
  });
}
const PAGE = 50;
const paged = <T,>(all: T[], url: URL) => { const p = Math.max(1, Number(url.searchParams.get('page') ?? 1)); return { items: all.slice((p - 1) * PAGE, p * PAGE), total: all.length }; };
const prepared = (method: string, contractId: string) => ({ txXdr: 'MOCK', authEntries: ['MOCK'], minResourceFee: '100000', summary: { contractId, method } });
const who = (b: Record<string, unknown>) => (typeof b.smartAccount === 'string' ? b.smartAccount : walletJson.address);
const c = config.contracts;
const { attackerDestination: _, ...demoRun } = demoJson;
async function samplePdf(name: string, code: string) {
  const res = await fetch(`/samples/${encodeURIComponent(name)}`).catch(() => null);
  if (!res?.ok) return HttpResponse.json({ ok: false, error: { code, message: 'No placeholder file' } }, { status: 404 });
  return new HttpResponse(await res.arrayBuffer(), { headers: { 'content-type': 'application/pdf' } });
}

export const handlers = [
  route('get', '/health', () => health),
  route('get', '/config', () => config),

  route('get', '/suppliers', ({ url }) => paged(db.suppliers({ q: url.searchParams.get('q'), status: url.searchParams.get('status') }), url)),
  route('post', '/suppliers', async ({ request }) => {
    const b = await json(request);
    if ([[b.legalName, 2], [b.taxId, 2], [b.payoutDestination, 56]].some(([v, n]) => String(v ?? '').length < Number(n))) throw new MockError(422, 'VALIDATION_FAILED', 'Invalid supplier');
    return db.createSupplier(b as never, walletJson.address);
  }, CHAIN, 201),
  route('get', '/suppliers/:id', ({ params }) => db.supplier(params.id)),
  route('post', '/suppliers/:id/keys', ({ params }) => db.addKey(params.id, walletJson.address), CHAIN),
  route('post', '/suppliers/:id/suspend', ({ params }) => db.suspend(params.id, walletJson.address), CHAIN),
  route('post', '/suppliers/:id/reactivate', ({ params }) => db.reactivate(params.id, walletJson.address), CHAIN),
  route('post', '/suppliers/:id/destination-change', async ({ params, request }) => { const b = await json(request); return db.requestChange(params.id, b.newDestination, b.nonce); }, CHAIN * 2),
  route('post', '/suppliers/:id/destination-change/approve/prepare', () => prepared('approve_destination_change', c.supplier_registry), CHAIN),
  route('post', '/suppliers/:id/destination-change/approve', async ({ params, request }) => db.approveChange(params.id, who(await json(request))), CHAIN),

  route('get', '/invoices', ({ url }) => paged(db.invoices({ status: url.searchParams.get('status'), supplierId: url.searchParams.get('supplierId') }), url)),
  route('post', '/invoices', async ({ request }) => {
    const f = await request.formData(), file = f.get('file');
    if (!(file instanceof File)) throw new MockError(422, 'NO_FILE', 'Upload a PDF or image');
    return db.upload(file, (f.get('supplierId') as string) || null, walletJson.address);
  }, 400, 201),
  route('get', '/invoices/:id', ({ params }) => db.invoice(params.id), 60),
  http.get(u('/invoices/:id/document'), ({ params }) => samplePdf(db.invoice(String(params.id)).fileName, 'DOCUMENT_GONE')),
  route('post', '/invoices/:id/screen', ({ params }) => db.screen(params.id), 1200),
  route('post', '/invoices/:id/approve/prepare', async ({ params, request }) => { db.canApprove(params.id, (await json(request)).confirmText); return prepared('evaluate', c.payment_policy); }, CHAIN),
  route('post', '/invoices/:id/approve', async ({ params, request }) => { const b = await json(request); return db.approve(params.id, who(b), b.confirmText); }, CHAIN),
  route('post', '/invoices/:id/pay/prepare', async ({ params, request }) => { db.canPay(params.id); return prepared((await json(request)).mode === ('confidential' as string) ? 'execute_confidential_payment' : 'execute_payment', c.settlement); }, CHAIN),
  route('post', '/invoices/:id/pay', async ({ params, request }) => { const b = await json(request); return db.pay(params.id, b.mode, who(b)); }, CHAIN),
  route('get', '/verdicts/:id', ({ params }) => db.verdict(params.id)),

  route('get', '/treasury', () => db.treasury()),
  route('post', '/treasury/supply', async ({ request }) => db.move('supply', (await json(request)).amountMinor, walletJson.address), CHAIN * 2),
  route('post', '/treasury/withdraw', async ({ request }) => db.move('withdraw', (await json(request)).amountMinor, walletJson.address), CHAIN * 2),
  route('get', '/treasury/cctp/:hash', ({ params }) => db.cctp(params.hash), 500),
  route('post', '/treasury/cctp/mint', () => db.mint(walletJson.address), CHAIN * 2),

  route('get', '/reconciliation', ({ url }) => db.reconciliation(url.searchParams.get('from'), url.searchParams.get('to'))),
  route('get', '/audit', ({ url }) => ({ entries: db.audit(url.searchParams.get('invoiceId')) })),

  route('get', '/agent/catalog', () => catalog),
  // Unpaid, so always a 402 challenge. The demo agent pays through the next route.
  route('get', '/agent/supplier-verification/:id', ({ params }) => {
    db.supplier(params.id);
    const { price: { amount, currency, network }, protocols } = catalog.services[0];
    throw new MockError(402, 'PAYMENT_REQUIRED', 'Pay to read this attestation', { challenge: 'MOCK', price: { amount, currency }, network, asset: config.external.usdcSac, recipient: walletJson.address, protocols });
  }),
  route('post', '/agent/demo-purchase', async ({ request }) => db.purchase((await json(request)).supplierId, agent.payer, catalog.services[0].price), CHAIN * 2),

  route('get', '/demo', () => demoRun),
  http.get(u('/demo/samples/:fileName'), ({ params }) => samplePdf(String(params.fileName), 'NOT_FOUND')),
  route('post', '/demo/reset', () => { db.reset(createState('demo-start')); return demoRun; }, 300),
];
