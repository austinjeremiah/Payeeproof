import type { FastifyReply } from 'fastify';

// The ApiResponse envelope from 00-CONTRACT §10, enforced in one place so no
// route can invent its own shape.

export function ok<T>(reply: FastifyReply, data: T, status = 200) {
  return reply.status(status).send({
    ok: true,
    data,
    meta: { requestId: reply.request.id, tookMs: Math.round(reply.elapsedTime) },
  });
}

export function fail(
  reply: FastifyReply,
  status: number,
  code: string,
  message: string,
  details?: unknown,
) {
  return reply.status(status).send({
    ok: false,
    error: { code, message, details },
    meta: { requestId: reply.request.id },
  });
}
