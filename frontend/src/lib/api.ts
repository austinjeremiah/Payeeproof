import type { ApiResponse } from '@/types/api';
import { env } from './env';

export class ApiError extends Error {
  constructor(public code: string, message: string, public details?: unknown, public status?: number) {
    super(message);
    this.name = 'ApiError';
  }
}

export const apiUrl = (path: string) => `${env.apiUrl}/api/v1${path}`;

const reach = (path: string, init?: RequestInit) =>
  fetch(apiUrl(path), init).catch(() => { throw new ApiError('NETWORK', 'The API could not be reached'); });
const envelope = async <T,>(res: Response) => {
  const body = (await res.json().catch(() => null)) as ApiResponse<T> | null;
  return typeof body?.ok === 'boolean' ? body : null;
};
function failure(res: Response, body: ApiResponse<unknown> | null) {
  // No envelope, or a plain NOT_FOUND: the route itself is missing. Missing things have their own codes (INVOICE_NOT_FOUND…).
  if (!body || body.ok) return new ApiError(res.status === 404 ? 'ROUTE_NOT_FOUND' : 'BAD_RESPONSE', `${res.status} ${res.statusText}`, null, res.status);
  const { code, message, details } = body.error;
  return new ApiError(code === 'NOT_FOUND' ? 'ROUTE_NOT_FOUND' : code, message, details, res.status);
}

/** Fetch one route and unwrap the `{ ok, data }` envelope from 00-CONTRACT §10. */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await reach(path, {
    ...init,
    headers: { ...(typeof init?.body === 'string' ? { 'content-type': 'application/json' } : {}), ...init?.headers },
  });
  const body = await envelope<T>(res);
  if (!body?.ok) throw failure(res, body);
  return body.data;
}
/** For routes that answer with a file. Their errors still come in the envelope. */
export async function apiFile(path: string): Promise<Blob> {
  const res = await reach(path);
  if (!res.ok) throw failure(res, await envelope(res));
  return res.blob();
}

export const post = <T,>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body: JSON.stringify(body) });

export function qs(params: object): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}
