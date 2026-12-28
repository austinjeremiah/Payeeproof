/**
 * Bound a promise. Every /health probe talks to a remote process (Postgres,
 * Redis, Soroban RPC) and any of them can be unreachable rather than fast-
 * failing — ioredis in particular retries a dead port indefinitely, which
 * hangs the health endpoint forever instead of reporting "degraded".
 */
export function withTimeout<T>(p: Promise<T>, ms: number, label = 'operation'): Promise<T> {
  return Promise.race([
    p,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms).unref(),
    ),
  ]);
}

/** Run a probe, returning false rather than throwing or hanging. */
export async function probe(
  fn: () => Promise<boolean>,
  ms: number,
  label: string,
): Promise<boolean> {
  try {
    return await withTimeout(fn(), ms, label);
  } catch {
    return false;
  }
}
