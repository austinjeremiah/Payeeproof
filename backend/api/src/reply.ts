import { CONTRACT_ERRORS } from '@payeeproof/shared-types';
import type { FastifyReply } from 'fastify';
import { SignerMissingError } from './chain.js';
import { ChainTimeoutError, ContractCallError } from './services/chain-read.js';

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

/** What a failed chain call means to the caller, in the codes of 00-CONTRACT §12. */
export function chainFail(reply: FastifyReply, e: unknown, details?: unknown) {
  const message = (e as Error).message;
  if (e instanceof SignerMissingError) return fail(reply, 503, 'SIGNER_NOT_CONFIGURED', message, details);
  if (e instanceof ChainTimeoutError) {
    return fail(reply, 504, 'CHAIN_TIMEOUT', message, { txHash: e.txHash });
  }
  const code = e instanceof ContractCallError ? e.contractErrorCode : null;
  return fail(reply, 409, (code && CONTRACT_ERRORS[code]) || 'CHAIN_ERROR', message, details);
}

/** Validation failure, shaped per 00-CONTRACT §10 rule 4: HTTP 422 + zod flatten. */
export function invalid(reply: FastifyReply, error: { flatten(): unknown }, message: string) {
  return fail(reply, 422, 'VALIDATION_FAILED', message, error.flatten());
}
