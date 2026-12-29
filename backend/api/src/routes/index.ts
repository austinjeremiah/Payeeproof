import type { FastifyInstance } from 'fastify';
import { agentRoutes } from './agent.js';
import { auditRoutes } from './audit.js';
import { autopilotRoutes } from './autopilot.js';
import { copilotRoutes } from './copilot.js';
import { configRoutes } from './config.js';
import { demoRoutes } from './demo.js';
import { invoiceRoutes } from './invoices.js';
import { rateRoutes } from './rates.js';
import { reconRoutes } from './reconciliation.js';
import { streamRoutes } from './stream.js';
import { supplierRoutes } from './suppliers.js';
import { treasuryRoutes } from './treasury.js';
import { verdictRoutes } from './verdicts.js';

/** Every route in 00-CONTRACT §10. A 404 here costs Frontend an hour. */
export async function registerRoutes(app: FastifyInstance) {
  await Promise.all([
    configRoutes(app),
    supplierRoutes(app),
    invoiceRoutes(app),
    verdictRoutes(app),
    treasuryRoutes(app),
    rateRoutes(app),
    reconRoutes(app),
    auditRoutes(app),
    autopilotRoutes(app),
    copilotRoutes(app),
    agentRoutes(app),
    streamRoutes(app),
    demoRoutes(app),
  ]);
}
