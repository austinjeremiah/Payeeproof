import type { FastifyInstance, FastifyReply } from 'fastify';
import { fail, ok } from '../reply.js';
import { currentRun, newRun, samplePdf } from '../services/demo.js';

const unavailable = (reply: FastifyReply) => (e: unknown) =>
  fail(reply, 503, 'DEMO_UNAVAILABLE', (e as Error).message);

/** The guided demo's invoices. */
export async function demoRoutes(app: FastifyInstance) {
  app.get('/api/v1/demo', (_req, reply) =>
    currentRun().then((run) => ok(reply, run), unavailable(reply)));

  app.post('/api/v1/demo/reset', (_req, reply) =>
    newRun().then((run) => ok(reply, run), unavailable(reply)));

  app.get('/api/v1/demo/samples/:fileName', async (req, reply) => {
    const { fileName } = req.params as { fileName: string };
    const pdf = await samplePdf(fileName).catch(() => null);
    if (!pdf) return fail(reply, 404, 'SAMPLE_NOT_FOUND', 'This is not one of the current sample invoices');
    return reply.header('content-type', 'application/pdf').send(pdf);
  });
}
