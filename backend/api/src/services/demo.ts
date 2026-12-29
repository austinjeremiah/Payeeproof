import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { OURS } from '@payeeproof/contract-clients';
import { supplierId } from '@payeeproof/mldsa';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { PYTHON_BIN, pythonScript } from '../python.js';
import { registryRead } from './chain-read.js';

/**
 * The guided demo: one real invoice, and a copy that asks to be paid somewhere
 * else. Every run needs a new invoice number, because the registry on-chain
 * accepts each invoice only once.
 */
const API_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DIR = join(API_ROOT, 'uploads/demo');
const FIXTURES = resolve(API_ROOT, '../fixtures/invoices');
const RUN_FILE = join(DIR, 'run.json');

const LEGAL_NAME = 'Northwind Components Ltd';
const TAX_ID = 'GB-1234567';

export interface DemoRun {
  supplier: { legalName: string; taxId: string; payoutDestination: string };
  invoiceNumber: string;
  amountMinor: string;
  currency: string;
  dueDate: string;
  cleanFile: string;
  tamperedFile: string;
}

const FIXTURE_RUN: DemoRun = {
  supplier: {
    legalName: LEGAL_NAME,
    taxId: TAX_ID,
    payoutDestination: 'GB74GYKRVFTUQHZ4EHELX37CVEE2SJ6GIOS2G3KF75CBESEPDK3E4ZG5',
  },
  invoiceNumber: 'NW-2026-0481',
  amountMinor: '50000000000',
  currency: 'USDC',
  dueDate: '2027-01-28',
  cleanFile: 'northwind-clean.pdf',
  tamperedFile: 'northwind-tampered.pdf',
};

export class DemoUnavailableError extends Error {}

const run = promisify(execFile);
let making: Promise<DemoRun> | null = null;

export async function currentRun(): Promise<DemoRun> {
  if (env.USE_FIXTURES) return FIXTURE_RUN;
  if (making) return making;
  const saved = await readFile(RUN_FILE, 'utf8').then(JSON.parse).catch(() => null);
  // A run belongs to one set of contracts. A new set starts a new run.
  return saved?.registry === OURS.supplier_registry ? saved.run : newRun();
}

export function newRun(): Promise<DemoRun> {
  if (env.USE_FIXTURES) return Promise.resolve(FIXTURE_RUN);
  making ??= makeRun().finally(() => (making = null));
  return making;
}

async function makeRun(): Promise<DemoRun> {
  const sid = supplierId(LEGAL_NAME, TAX_ID);
  const row = await prisma.supplier.findUnique({ where: { supplierId: sid } });
  if (!row) {
    throw new DemoUnavailableError(`${LEGAL_NAME} is missing. Run: pnpm -F @payeeproof/api db:seed`);
  }
  const registered = (await registryRead.getDestination(sid)) ?? row.payoutDestination;
  // The copy pays the address the supplier will move to later in the demo.
  const elsewhere = [env.DEMO_NEW_DESTINATION, FIXTURE_RUN.supplier.payoutDestination].find(
    (a) => a && a !== registered,
  );
  if (!elsewhere) throw new DemoUnavailableError('DEMO_NEW_DESTINATION is not set in .env');

  const invoiceNumber = `NW-2026-${String(Math.floor(Date.now() / 1000) % 1e7).padStart(7, '0')}`;
  const made: DemoRun = {
    ...FIXTURE_RUN,
    supplier: { ...FIXTURE_RUN.supplier, payoutDestination: registered },
    invoiceNumber,
    cleanFile: `northwind-${invoiceNumber}.pdf`,
    tamperedFile: `northwind-${invoiceNumber}-REVISED.pdf`,
  };
  await mkdir(DIR, { recursive: true });
  const pdf = (file: string, payTo: string) =>
    run(PYTHON_BIN, [
      pythonScript('make_invoice.py'), join(DIR, file), invoiceNumber, '5,000.00', 'USDC', payTo, made.dueDate,
    ]);
  await Promise.all([pdf(made.cleanFile, registered), pdf(made.tamperedFile, elsewhere)]);
  await writeFile(RUN_FILE, JSON.stringify({ registry: OURS.supplier_registry, run: made }));
  return made;
}

/** One of the current run's two PDFs, or null for any other name. */
export async function samplePdf(fileName: string): Promise<Buffer | null> {
  const { cleanFile, tamperedFile } = await currentRun();
  if (fileName !== cleanFile && fileName !== tamperedFile) return null;
  return readFile(join(env.USE_FIXTURES ? FIXTURES : DIR, fileName));
}
