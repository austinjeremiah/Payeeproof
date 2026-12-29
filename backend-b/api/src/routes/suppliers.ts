import {
  CONTRACT_ERRORS,
  CreateSupplierBody,
  DestinationChangeBody,
  type Supplier,
} from '@payeeproof/shared-types';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../db.js';
import { env } from '../env.js';
import {
  DEMO,
  SUPPLIER_ACME,
  SUPPLIER_NORTHWIND,
} from '../fixtures/index.js';
import { fail, invalid, notImplemented, ok } from '../reply.js';
import { audit } from '../services/audit.js';
import { ContractCallError } from '../services/chain-read.js';
import { supplierId } from '@payeeproof/mldsa';
import { nextNonce, signDestinationChange, submitDestinationChange } from '../services/supplier-keys.js';
import { publish } from '../stream.js';

const ALL: Supplier[] = [SUPPLIER_NORTHWIND, SUPPLIER_ACME];

export async function supplierRoutes(app: FastifyInstance) {
  app.post('/api/v1/suppliers', async (req, reply) => {
    const body = CreateSupplierBody.safeParse(req.body);
    if (!body.success) return invalid(reply, body.error, 'Invalid supplier');
    if (env.USE_FIXTURES) {
      return ok(reply, { ...SUPPLIER_NORTHWIND, ...pickOverrides(body.data) }, 201);
    }
    const sid = supplierId(body.data.legalName, body.data.taxId);
    const existing = await prisma.supplier.findUnique({ where: { supplierId: sid } });
    if (existing) return fail(reply, 409, 'SUPPLIER_EXISTS', 'Supplier already registered');

    const row = await prisma.supplier.create({
      data: {
        supplierId: sid,
        legalName: body.data.legalName,
        taxId: body.data.taxId,
        payoutDestination: body.data.payoutDestination,
        mldsaPublicKey: body.data.mldsaPublicKey ?? null,
        metadataHash: '00'.repeat(32),
        status: 'ACTIVE',
      },
    });
    await audit(null, 'system', 'supplier_created', { supplierId: sid });
    return ok(reply, toSupplierDto(row), 201);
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
    const page = Math.max(1, Number((req.query as { page?: string }).page ?? 1));
    const take = 50;
    const where = {
      ...(status ? { status: status.toUpperCase() as never } : {}),
      ...(q
        ? {
            OR: [
              { legalName: { contains: q, mode: 'insensitive' as const } },
              { taxId: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.supplier.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * take,
        take,
      }),
      prisma.supplier.count({ where }),
    ]);
    return ok(reply, { items: rows.map(toSupplierDto), total });
  });

  app.get('/api/v1/suppliers/:supplierId', async (req, reply) => {
    const { supplierId } = req.params as { supplierId: string };
    if (env.USE_FIXTURES) {
      const found = ALL.find((s) => s.supplierId === supplierId) ?? SUPPLIER_NORTHWIND;
      return ok(reply, found);
    }
    const row = await prisma.supplier.findUnique({ where: { supplierId } });
    if (!row) return fail(reply, 404, 'SUPPLIER_NOT_FOUND', 'Supplier is not registered');
    return ok(reply, toSupplierDto(row));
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

    const { supplierId: sid } = req.params as { supplierId: string };
    const supplier = await prisma.supplier.findUnique({ where: { supplierId: sid } });
    if (!supplier) {
      return fail(reply, 404, 'SUPPLIER_NOT_FOUND', 'Supplier is not registered');
    }

    try {
      // Always from the chain, never Postgres: the contract demands
      // stored_nonce + 1 exactly.
      const nonce = await nextNonce(sid);

      // Either the supplier sent us a signature, or (demo) we produce one.
      let signature: Uint8Array;
      if (body.data.signature) {
        signature = new Uint8Array(Buffer.from(body.data.signature, 'base64url'));
      } else {
        ({ signature } = await signDestinationChange({
          supplierDbId: supplier.id,
          supplierIdHex: sid,
          newDestination: body.data.newDestination,
          nonce,
        }));
      }

      const { txHash, ledger } = await submitDestinationChange({
        supplierIdHex: sid,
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

      await audit(null, 'system', 'destination_change_requested', {
        supplierId: sid,
        newDestination: body.data.newDestination,
        nonce: nonce.toString(),
        signatureBytes: signature.length,
      }, txHash, ledger);
      await publish('supplier.change_requested', {
        supplierId: sid,
        newDestination: body.data.newDestination,
      });

      return ok(reply, {
        pending: {
          newDestination: change.newDestination,
          nonce: change.nonce.toString(),
          requestedAt: change.createdAt.toISOString(),
        },
        txHash,
      });
    } catch (e) {
      const code = e instanceof ContractCallError && e.contractErrorCode
        ? CONTRACT_ERRORS[e.contractErrorCode] ?? 'CHAIN_ERROR'
        : 'CHAIN_ERROR';
      return fail(reply, 409, code, (e as Error).message);
    }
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
    const { supplierId: sid } = _req.params as { supplierId: string };
    const row = await prisma.supplier.update({
      where: { supplierId: sid },
      data: { status: 'SUSPENDED' },
    }).catch(() => null);
    if (!row) return fail(reply, 404, 'SUPPLIER_NOT_FOUND', 'Supplier is not registered');
    await audit(null, 'system', 'supplier_suspended', { supplierId: sid });
    return ok(reply, toSupplierDto(row));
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

/** Prisma row -> the Supplier shape in 00-CONTRACT §7. */
function toSupplierDto(s: {
  supplierId: string; legalName: string; taxId: string; payoutDestination: string;
  mldsaPublicKey: string | null; status: string; metadataHash: string; nonce: bigint;
  lastChangeAt: Date | null; onChain: boolean; createdAt: Date;
}) {
  return {
    supplierId: s.supplierId,
    legalName: s.legalName,
    taxId: s.taxId,
    payoutDestination: s.payoutDestination,
    mldsaPublicKey: s.mldsaPublicKey,
    status: s.status,
    metadataHash: s.metadataHash,
    nonce: s.nonce.toString(),
    lastChangeAt: s.lastChangeAt?.toISOString() ?? null,
    onChain: s.onChain,
    createdAt: s.createdAt.toISOString(),
  };
}
