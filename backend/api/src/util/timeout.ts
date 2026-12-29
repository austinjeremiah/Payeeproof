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

/** The public testnet RPC refuses calls when it is busy. Those are worth repeating. */
export async function retryWhenBusy<T>(call: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call();
    } catch (e) {
      const text = `${(e as Error)?.message ?? ''} ${JSON.stringify(e)}`;
      if (attempt === 5 || !/queue full|retry later|too many|\b(429|502|503)\b|ECONNRESET|fetch failed/i.test(text)) throw e;
      await new Promise((r) => setTimeout(r, attempt * 700));
    }
  }
}
