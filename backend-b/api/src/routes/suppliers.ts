import {
  CreateSupplierBody,
  DestinationChangeBody,
  type Supplier,
} from '@payeeproof/shared-types';
import type { FastifyInstance } from 'fastify';
import { env } from '../env.js';
import {
  DEMO,
  SUPPLIER_ACME,
  SUPPLIER_NORTHWIND,
} from '../fixtures/index.js';
import { invalid, notImplemented, ok } from '../reply.js';

const ALL: Supplier[] = [SUPPLIER_NORTHWIND, SUPPLIER_ACME];

export async function supplierRoutes(app: FastifyInstance) {
  app.post('/api/v1/suppliers', async (req, reply) => {
    const body = CreateSupplierBody.safeParse(req.body);
    if (!body.success) return invalid(reply, body.error, 'Invalid supplier');
    if (env.USE_FIXTURES) {
      return ok(reply, { ...SUPPLIER_NORTHWIND, ...pickOverrides(body.data) }, 201);
    }
    return notImplemented(reply, 'B3', 'Supplier creation');
  });

  app.get('/api/v1/suppliers', async (req, reply) => {
    const { status, q } = req.query as { status?: string; q?: string };
    if (env.USE_FIXTURES) {
      let items = ALL;
      if (status) items = items.filter((s) => s.status === status.toUpperCase());
      if (q) {
        const needle = q.toLowerCase();
        items = items.filter(
          (s) =>
            s.legalName.toLowerCase().includes(needle) ||
            s.taxId.toLowerCase().includes(needle),
        );
      }
      return ok(reply, { items, total: items.length });
    }
    return notImplemented(reply, 'B3', 'Supplier list');
  });

  app.get('/api/v1/suppliers/:supplierId', async (req, reply) => {
    const { supplierId } = req.params as { supplierId: string };
    if (env.USE_FIXTURES) {
      const found = ALL.find((s) => s.supplierId === supplierId) ?? SUPPLIER_NORTHWIND;
      return ok(reply, found);
    }
    return notImplemented(reply, 'B3', 'Supplier detail');
  });

  /** Dev only — generates a demo ML-DSA-65 keypair. Real suppliers hold their own. */
  app.post('/api/v1/suppliers/:supplierId/keys', async (req, reply) => {
    const { supplierId } = req.params as { supplierId: string };
    if (env.USE_FIXTURES) {
      return ok(reply, {
        supplierId,
        mldsaPublicKey: SUPPLIER_NORTHWIND.mldsaPublicKey,
        seedRef: `demo:${supplierId}`,
      });
    }
    return notImplemented(reply, 'B4', 'Demo keypair generation');
  });

  app.post('/api/v1/suppliers/:supplierId/destination-change', async (req, reply) => {
    const body = DestinationChangeBody.safeParse(req.body);
    if (!body.success) return invalid(reply, body.error, 'Invalid destination change');
    if (env.USE_FIXTURES) {
      return ok(reply, {
        pending: {
          newDestination: body.data.newDestination,
          nonce: String(body.data.nonce ?? 1),
          requestedAt: new Date().toISOString(),
        },
        // A real ML-DSA-65 destination-change tx Backend A landed on testnet.
        txHash: 'd39d4f09fda46084844532e3fa12ac1ccc125d44756b3940654283523439c890',
      });
    }
    return notImplemented(reply, 'B4', 'Signed destination change');
  });

  app.post(
    '/api/v1/suppliers/:supplierId/destination-change/approve',
    async (_req, reply) => {
      if (env.USE_FIXTURES) {
        return ok(reply, {
          destination: DEMO.attackerDestination,
          txHash: '0439c44892cc6a1dd415ab47592ebd3800785091099078a152a60e23343d87ea',
        });
      }
      return notImplemented(reply, 'B8', 'Destination change approval');
    },
  );

  app.post('/api/v1/suppliers/:supplierId/suspend', async (_req, reply) => {
    if (env.USE_FIXTURES) {
      return ok(reply, { ...SUPPLIER_NORTHWIND, status: 'SUSPENDED' });
    }
    return notImplemented(reply, 'B3', 'Supplier suspension');
  });
}

/** Echo back what the caller sent so the UI sees its own input, not Northwind. */
function pickOverrides(d: {
  legalName: string;
  taxId: string;
  payoutDestination: string;
}): Partial<Supplier> {
  return {
    legalName: d.legalName,
    taxId: d.taxId,
    payoutDestination: d.payoutDestination,
  };
}
