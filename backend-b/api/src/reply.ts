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

/**
 * The route exists and its contract is frozen, but the live implementation
 * lands in a later phase. A 501 with the owning phase is honest and tells
 * Frontend to keep using fixtures; a 404 would imply we had not built it.
 */
export function notImplemented(reply: FastifyReply, phase: string, what: string) {
  return fail(
    reply,
    501,
    'NOT_IMPLEMENTED',
    `${what} is not wired to live data yet (phase ${phase}). Run with USE_FIXTURES=true.`,
  );
}

/** Validation failure, shaped per 00-CONTRACT §10 rule 4: HTTP 422 + zod flatten. */
export function invalid(reply: FastifyReply, error: { flatten(): unknown }, message: string) {
  return fail(reply, 422, 'VALIDATION_FAILED', message, error.flatten());
}
