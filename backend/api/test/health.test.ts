import { EXTERNAL } from '@payeeproof/contract-clients';
import type { FastifyInstance } from 'fastify';
import { connect } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/env.js';
import { buildApp } from '../src/server.js';

/** Can something be reached at this URL's host and port? */
const reachable = (url: string) =>
  new Promise<boolean>((resolve) => {
    const { hostname, port } = new URL(url);
    const socket = connect({ host: hostname, port: Number(port), timeout: 1000 });
    const done = (up: boolean) => (socket.destroy(), resolve(up));
    socket.on('connect', () => done(true)).on('error', () => done(false)).on('timeout', () => done(false));
  });
const servicesUp = (await Promise.all([env.DATABASE_URL, env.REDIS_URL].map(reachable))).every(Boolean);

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

describe('GET /api/v1/health', () => {
  // Skipped, not failed, when they are not running. `pnpm db:up` starts them.
  it.skipIf(!servicesUp)('reports healthy with Postgres and Redis up', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ok).toBe(true);
    expect(body.data.db).toBe(true);
    expect(body.data.redis).toBe(true);
    expect(body.data.status).toBe('healthy');
  });

  it('reports Protocol 30 — the version the whole project assumes', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.json().data.protocol).toBe(30);
  });

  it('wraps the response in the 00-CONTRACT §10 envelope', async () => {
    const body = (await app.inject({ method: 'GET', url: '/api/v1/health' })).json();
    expect(body).toHaveProperty('data');
    expect(body.meta).toHaveProperty('requestId');
    expect(body.meta).toHaveProperty('tookMs');
  });
});

describe('GET /api/v1/config', () => {
  it('serves the network block Frontend needs', async () => {
    const body = (await app.inject({ method: 'GET', url: '/api/v1/config' })).json();
    expect(body.ok).toBe(true);
    expect(body.data.network.passphrase).toBe('Test SDF Network ; September 2015');
    expect(body.data.network.explorerBase).toContain('stellar.expert');
  });

  it('exposes verified external addresses', async () => {
    const { external } = (await app.inject({ method: 'GET', url: '/api/v1/config' })).json().data;
    // Not hardcoded: we pay with our own test USDC now and Circle's at the end.
    expect(external.usdcSac).toMatch(/^C[A-Z2-7]{55}$/);
    expect(external.usdcSac).toBe(EXTERNAL.usdc_sac);
    expect(external.webauthnVerifier).toMatch(/^C[A-Z2-7]{55}$/);
    expect(external.smartAccountWasmHash).toHaveLength(64);
  });

  it('reports every contract id as either a real C-address or a TODO marker', async () => {
    const { contracts } = (await app.inject({ method: 'GET', url: '/api/v1/config' })).json().data;
    for (const [name, id] of Object.entries(contracts)) {
      expect(
        /^C[A-Z2-7]{55}$/.test(String(id)) || String(id).startsWith('TODO_'),
        `${name} = ${id} is neither a contract id nor a TODO marker`,
      ).toBe(true);
    }
  });

  it('derives each feature flag from whether its contract is deployed', async () => {
    // Deliberately not hardcoding which contracts are live: Backend A deploys
    // through A8–A13 during the hackathon and this assertion must stay true
    // the whole way, not need editing after every deploy.
    const { features, contracts } = (
      await app.inject({ method: 'GET', url: '/api/v1/config' })
    ).json().data;
    const live = (k: string) => !String(contracts[k]).startsWith('TODO_');

    // Live as contracts, but this app can't pay with them yet.
    expect(features.confidential).toBe(false);
    expect(features.proofs).toBe(live('po_range_verifier'));
    expect(features.treasury).toBe(live('treasury_adapter'));
  });

  it('has Backend A\'s three shipped contracts available to the API', async () => {
    // supplier_registry (A4), invoice_registry (A6) and payment_policy (A7)
    // are live on testnet; phases B4/B7 read them directly.
    const { contracts } = (await app.inject({ method: 'GET', url: '/api/v1/config' })).json().data;
    for (const k of ['supplier_registry', 'invoice_registry', 'payment_policy']) {
      expect(contracts[k], `${k} should be deployed`).toMatch(/^C[A-Z2-7]{55}$/);
    }
  });
});

describe('error envelope', () => {
  it('returns a typed 404 rather than bare HTML', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/does-not-exist' });
    expect(res.statusCode).toBe(404);
    const body = res.json();
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe('NOT_FOUND');
  });
});
