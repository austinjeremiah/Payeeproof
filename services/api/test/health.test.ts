import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/server.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

describe('GET /api/v1/health', () => {
  it('reports healthy with Postgres and Redis up', async () => {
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
    expect(external.usdcSac).toBe('CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA');
    expect(external.webauthnVerifier).toMatch(/^C[A-Z2-7]{55}$/);
    expect(external.smartAccountWasmHash).toHaveLength(64);
  });

  it('gates features off while Backend A contracts are undeployed', async () => {
    const { features, contracts } = (
      await app.inject({ method: 'GET', url: '/api/v1/config' })
    ).json().data;
    // Every one of ours is still a TODO placeholder, so every chain-backed
    // feature must report false — this is what greys out Frontend's nav.
    expect(Object.values(contracts).every((v) => String(v).startsWith('TODO_'))).toBe(true);
    expect(features.confidential).toBe(false);
    expect(features.proofs).toBe(false);
    expect(features.treasury).toBe(false);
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
