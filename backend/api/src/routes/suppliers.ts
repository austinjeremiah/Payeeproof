import {
  CreateSupplierBody,
  DestinationChangeBody,
  type Supplier,
} from '@payeeproof/shared-types';
import { StrKey } from '@stellar/stellar-sdk';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../db.js';
import { env } from '../env.js';
import {
  DEMO,
  SUPPLIER_ACME,
  SUPPLIER_NORTHWIND,
} from '../fixtures/index.js';
import { chainFail, fail, invalid, ok } from '../reply.js';
import { audit } from '../services/audit.js';
import { registryRead } from '../services/chain-read.js';
import { supplierId } from '@payeeproof/mldsa';
import {
  SupplierKeyMissingError,
  generateDemoKey,
  nextNonce,
  signDestinationChange,
  submitDestinationChange,
} from '../services/supplier-keys.js';
import {
  approveChange,
  metadataHash,
  registerOnChain,
  setSuspended,
  syncOrCached,
} from '../services/suppliers.js';
import { publish } from '../stream.js';

const ALL: Supplier[] = [SUPPLIER_NORTHWIND, SUPPLIER_ACME];

const isAddress = (a: string) => StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a);
/** An ML-DSA-65 public key: 1,952 bytes. */
const isMldsaKey = (key: string) => Buffer.from(key, 'base64url').length === 1952;
const fixtureTx = 'd39d4f09fda46084844532e3fa12ac1ccc125d44756b3940654283523439c890';

export async function supplierRoutes(app: FastifyInstance) {
  app.post('/api/v1/suppliers', async (req, reply) => {
    const body = CreateSupplierBody.safeParse(req.body);
    if (!body.success) return invalid(reply, body.error, 'Invalid supplier');
    if (env.USE_FIXTURES) {
      return ok(reply, { ...SUPPLIER_NORTHWIND, ...pickOverrides(body.data) }, 201);
    }
    const { legalName, taxId, payoutDestination, generateKey } = body.data;
    if (!isAddress(payoutDestination)) {
      return fail(reply, 422, 'VALIDATION_FAILED', 'The payout address is not a valid Stellar address');
    }
    if (body.data.mldsaPublicKey && !isMldsaKey(body.data.mldsaPublicKey)) {
      return fail(reply, 422, 'VALIDATION_FAILED', 'An ML-DSA-65 public key has 1,952 bytes');
    }

    const sid = supplierId(legalName, taxId);
    const existing = await prisma.supplier.findUnique({ where: { supplierId: sid } });
    if (existing && existing.status !== 'PENDING') {
      return fail(reply, 409, 'SUPPLIER_EXISTS', 'Supplier already registered');
    }
    try {
      // Registered on-chain but unknown here, for example after a database reset.
      const onChain = registryRead.available() ? await registryRead.getSupplier(sid) : null;
      if (onChain && onChain.payoutDestination !== payoutDestination) {
        return fail(reply, 409, 'SUPPLIER_EXISTS',
          'This supplier is already registered on-chain with another payout address.');
      }
      const mldsaPublicKey =
        onChain?.mldsaPublicKey ??
        body.data.mldsaPublicKey ??
        existing?.mldsaPublicKey ??
        (generateKey ? await generateDemoKey(sid) : null);

      const data = { payoutDestination, mldsaPublicKey, metadataHash: metadataHash(legalName, taxId) };
      const row = await prisma.supplier.upsert({
        where: { supplierId: sid },
        create: { supplierId: sid, legalName, taxId, status: 'PENDING', ...data },
        update: data,
      });
      if (!existing) await audit(null, 'system', 'supplier_created', { supplierId: sid });
      if (!mldsaPublicKey) return ok(reply, toSupplierDto(row), 201);

      const { supplier, txHash } = await registerOnChain(row);
      return ok(reply, { ...toSupplierDto(supplier), txHash }, 201);
    } catch (e) {
      return chainFail(reply, e);
    }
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
    const items = (await Promise.all(rows.map(syncOrCached))).map(toSupplierDto);
    return ok(reply, { items, total });
  });

  app.get('/api/v1/suppliers/:supplierId', async (req, reply) => {
    const { supplierId } = req.params as { supplierId: string };
    if (env.USE_FIXTURES) {
      const found = ALL.find((s) => s.supplierId === supplierId) ?? SUPPLIER_NORTHWIND;
      return ok(reply, found);
    }
    const row = await prisma.supplier.findUnique({ where: { supplierId } });
    if (!row) return fail(reply, 404, 'SUPPLIER_NOT_FOUND', 'Supplier is not registered');
    return ok(reply, toSupplierDto(await syncOrCached(row)));
  });

  /** Demo only: makes a signing key here and registers the supplier with it. Real suppliers hold their own. */
  app.post('/api/v1/suppliers/:supplierId/keys', async (req, reply) => {
    const { supplierId } = req.params as { supplierId: string };
    if (env.USE_FIXTURES) {
      return ok(reply, { ...SUPPLIER_NORTHWIND, supplierId, txHash: fixtureTx });
    }
    const found = await prisma.supplier.findUnique({ where: { supplierId } });
    if (!found) return fail(reply, 404, 'SUPPLIER_NOT_FOUND', 'Supplier is not registered');
    const row = await syncOrCached(found);
    if (row.mldsaPublicKey && row.status !== 'PENDING') {
      return fail(reply, 409, 'SUPPLIER_EXISTS', 'This supplier already has a signing key');
    }
    try {
      const mldsaPublicKey = row.mldsaPublicKey ?? (await generateDemoKey(supplierId));
      const { supplier, txHash } = await registerOnChain(
        await prisma.supplier.update({ where: { id: row.id }, data: { mldsaPublicKey } }),
      );
      return ok(reply, { ...toSupplierDto(supplier), txHash });
    } catch (e) {
      return chainFail(reply, e);
    }
  });

  app.post('/api/v1/suppliers/:supplierId/destination-change', async (req, reply) => {
    const body = DestinationChangeBody.safeParse(req.body);
    if (!body.success) return invalid(reply, body.error, 'Invalid destination change');
    if (env.USE_FIXTURES) {
      return ok(reply, {
        pending: {
          oldDestination: SUPPLIER_NORTHWIND.payoutDestination,
          newDestination: body.data.newDestination,
          nonce: String(body.data.nonce ?? 1),
          requestedAt: new Date().toISOString(),
        },
        // A real ML-DSA-65 destination-change tx Backend A landed on testnet.
        txHash: fixtureTx,
      });
    }

    const { supplierId: sid } = req.params as { supplierId: string };
    const found = await prisma.supplier.findUnique({ where: { supplierId: sid } });
    if (!found) {
      return fail(reply, 404, 'SUPPLIER_NOT_FOUND', 'Supplier is not registered');
    }
    if (!isAddress(body.data.newDestination)) {
      return fail(reply, 422, 'VALIDATION_FAILED', 'The new payout address is not a valid Stellar address');
    }
    const supplier = await syncOrCached(found);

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
          supplierIdHex: sid,
          mldsaPublicKey: supplier.mldsaPublicKey,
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
        oldDestination: supplier.payoutDestination,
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
          oldDestination: change.oldDestination,
          newDestination: change.newDestination,
          nonce: change.nonce.toString(),
          requestedAt: change.createdAt.toISOString(),
        },
        txHash,
      });
    } catch (e) {
      if (e instanceof SupplierKeyMissingError) {
        return fail(reply, 409, 'SUPPLIER_KEY_MISSING', e.message);
      }
      return chainFail(reply, e);
    }
  });

  app.post('/api/v1/suppliers/:supplierId/destination-change/approve', async (req, reply) => {
    if (env.USE_FIXTURES) {
      return ok(reply, {
        destination: DEMO.attackerDestination,
        txHash: '0439c44892cc6a1dd415ab47592ebd3800785091099078a152a60e23343d87ea',
      });
    }
    const { supplierId: sid } = req.params as { supplierId: string };
    const row = await prisma.supplier.findUnique({ where: { supplierId: sid } });
    if (!row) return fail(reply, 404, 'SUPPLIER_NOT_FOUND', 'Supplier is not registered');
    try {
      const approved = await approveChange(row);
      await publish('supplier.change_approved', { supplierId: sid, newDestination: approved.destination });
      return ok(reply, approved);
    } catch (e) {
      return chainFail(reply, e);
    }
  });

  for (const action of ['suspend', 'reactivate'] as const) {
    const suspended = action === 'suspend';
    app.post(`/api/v1/suppliers/:supplierId/${action}`, async (req, reply) => {
      if (env.USE_FIXTURES) {
        const status = suspended ? 'SUSPENDED' : 'ACTIVE';
        return ok(reply, { ...SUPPLIER_NORTHWIND, status, txHash: fixtureTx });
      }
      const { supplierId: sid } = req.params as { supplierId: string };
      const row = await prisma.supplier.findUnique({ where: { supplierId: sid } });
      if (!row) return fail(reply, 404, 'SUPPLIER_NOT_FOUND', 'Supplier is not registered');
      try {
        const { supplier, txHash } = await setSuspended(row, suspended);
        return ok(reply, { ...toSupplierDto(supplier), txHash });
      } catch (e) {
        return chainFail(reply, e);
      }
    });
  }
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
  contactEmail?: string | null; preferredCurrency?: string | null;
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
    // The address this supplier's invoices arrive from, and what it expects
    // to be paid in. Neither authorises anything: the first only tells the
    // mailbox when a sender is the one on file, the second tells the treasury
    // which currency to go and acquire before settling.
    contactEmail: s.contactEmail ?? null,
    preferredCurrency: s.preferredCurrency ?? null,
  };
}
