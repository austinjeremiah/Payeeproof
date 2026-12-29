import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/server.js';

// Gate B2: every route in 00-CONTRACT §10 must exist. Frontend builds against
// these, so a 404 here is an hour of someone else's time.
let app: FastifyInstance;
beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});
afterAll(async () => {
  await app.close();
});

const SID = 'a'.repeat(64);
const CLEAN = '11111111-1111-4111-8111-111111111111';
const TAMPERED = '22222222-2222-4222-8222-222222222222';
const DEST = 'GB74GYKRVFTUQHZ4EHELX37CVEE2SJ6GIOS2G3KF75CBESEPDK3E4ZG5';

const ROUTES: Array<[string, string, unknown?]> = [
  ['GET', '/api/v1/health'],
  ['GET', '/api/v1/config'],
  ['POST', '/api/v1/suppliers', { legalName: 'Smoke Ltd', taxId: 'GB-1', payoutDestination: DEST }],
  ['GET', '/api/v1/suppliers'],
  ['GET', `/api/v1/suppliers/${SID}`],
  ['POST', `/api/v1/suppliers/${SID}/keys`, {}],
  ['POST', `/api/v1/suppliers/${SID}/destination-change`, { newDestination: DEST, nonce: 1 }],
  ['POST', `/api/v1/suppliers/${SID}/destination-change/approve`, {}],
  ['POST', `/api/v1/suppliers/${SID}/suspend`, {}],
  ['POST', `/api/v1/suppliers/${SID}/reactivate`, {}],
  ['GET', '/api/v1/invoices'],
  ['GET', `/api/v1/invoices/${CLEAN}`],
  ['GET', `/api/v1/invoices/${CLEAN}/document`],
  ['POST', `/api/v1/invoices/${CLEAN}/screen`, {}],
  ['POST', `/api/v1/invoices/${CLEAN}/approve`, {}],
  ['POST', `/api/v1/invoices/${CLEAN}/pay`, { mode: 'public' }],
  ['GET', `/api/v1/verdicts/${'c9'.repeat(32)}`],
  ['GET', '/api/v1/treasury'],
  ['POST', '/api/v1/treasury/supply', { amountMinor: '1' }],
  ['POST', '/api/v1/treasury/withdraw', { amountMinor: '1' }],
  ['GET', `/api/v1/treasury/cctp/${'ab'.repeat(32)}`],
  ['POST', '/api/v1/treasury/cctp/mint', { message: '0xab', attestation: '0xcd' }],
  ['GET', '/api/v1/rates?base=EUR&quote=USD'],
  ['GET', '/api/v1/reconciliation'],
  ['GET', '/api/v1/audit'],
  ['GET', '/api/v1/agent/catalog'],
  ['GET', '/api/v1/demo'],
  ['GET', '/api/v1/demo/samples/northwind-clean.pdf'],
  ['POST', '/api/v1/demo/reset'],
];

describe('every §10 route is registered', () => {
  it.each(ROUTES)('%s %s', async (method, url, payload) => {
    const res = await app.inject({ method: method as 'GET', url, payload: payload as object });
    expect(res.statusCode, `${method} ${url} should not 404`).not.toBe(404);
    expect(res.statusCode).toBeLessThan(500);
  });
});

describe('the block', () => {
  it('refuses to approve a tampered invoice with BENEFICIARY_MISMATCH', async () => {
    const res = await app.inject({ method: 'POST', url: `/api/v1/invoices/${TAMPERED}/approve`, payload: {} });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('BENEFICIARY_MISMATCH');
  });

  it('refuses to pay it, and surfaces the chain refusal for the UI', async () => {
    const res = await app.inject({ method: 'POST', url: `/api/v1/invoices/${TAMPERED}/pay`, payload: { mode: 'public' } });
    expect(res.statusCode).toBe(409);
    const err = res.json().error;
    expect(err.code).toBe('BENEFICIARY_MISMATCH');
    expect(err.details.simulation).toContain('#12');
    expect(err.details.expected).not.toBe(err.details.observed);
  });

  it('shows the tampered invoice as BLOCKED with the mismatch finding', async () => {
    const d = (await app.inject({ method: 'GET', url: `/api/v1/invoices/${TAMPERED}` })).json().data;
    expect(d.status).toBe('BLOCKED');
    expect(d.findings[0].code).toBe('BENEFICIARY_MISMATCH');
    expect(d.findings[0].severity).toBe('BLOCK');
  });

  it('gives the clean and tampered copies different invoice hashes', async () => {
    const clean = (await app.inject({ method: 'GET', url: `/api/v1/invoices/${CLEAN}` })).json().data;
    const bad = (await app.inject({ method: 'GET', url: `/api/v1/invoices/${TAMPERED}` })).json().data;
    // §8.2 puts the beneficiary inside the hash, so swapping the payout
    // address is itself the first fraud signal.
    expect(clean.invoiceHash).not.toBe(bad.invoiceHash);
    expect(clean.invoiceHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('private payments', () => {
  it('are refused, not quietly paid in public', async () => {
    const res = await app.inject({ method: 'POST', url: `/api/v1/invoices/${CLEAN}/pay`, payload: { mode: 'confidential' } });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('CONFIDENTIAL_UNAVAILABLE');
  });
});

describe('agent payments are 402-gated', () => {
  it('demands payment without a receipt', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/v1/agent/supplier-verification/${SID}` });
    expect(res.statusCode).toBe(402);
    expect(res.json().error.code).toBe('PAYMENT_REQUIRED');
  });

  it('serves the attestation once paid', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/agent/supplier-verification/${SID}`,
      headers: { 'x-payment': 'receipt' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.attestation.registered).toBe(true);
  });
});

describe('validation', () => {
  it('returns 422 with a zod flatten, per §10 rule 4', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/suppliers', payload: { legalName: 'x' } });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('VALIDATION_FAILED');
    expect(res.json().error.details).toHaveProperty('fieldErrors');
  });
});
