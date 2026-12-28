import type { FastifyInstance } from 'fastify';
import { configRoutes } from './config.js';

// Phase B2 adds the remaining nine route modules from 00-CONTRACT §10 here
// (suppliers, invoices, verdicts, treasury, rates, reconciliation, audit,
// agent, stream).
export async function registerRoutes(app: FastifyInstance) {
  await Promise.all([configRoutes(app)]);
}
