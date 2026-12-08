import type { FeedStatus } from './types';

interface Entry<T> {
  data: T;
  fetchedAt: number; // last successful fetch
  lastAttempt: number;
  lastOk: boolean;
  error?: string;
}

export interface CacheResult<T> {
  data: T | null;
  status: FeedStatus;
  fetchedAt: number | null;
  error?: string;
}

// Survive Next.js dev hot-reloads by parking the store on globalThis.
const g = globalThis as unknown as {
  __gimCache?: Map<string, Entry<unknown>>;
  __gimInflight?: Map<string, Promise<unknown>>;
};
const store = (g.__gimCache ??= new Map());
const inflight = (g.__gimInflight ??= new Map());

/**
 * Stale-while-error cache.
 *  - Within ttl: return cached data without touching upstream.
 *  - After ttl: refetch. On success -> LIVE. On failure -> last good data as CACHED (or DOWN if none).
 *  - Failures are retried no sooner than `retryMs` to avoid hammering a broken upstream.
 *  - Concurrent callers share one in-flight request.
 */
export async function cached<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
  retryMs = Math.min(ttlMs, 30_000),
): Promise<CacheResult<T>> {
  const now = Date.now();
  const hit = store.get(key) as Entry<T> | undefined;

  if (hit) {
    const fresh = hit.lastOk && now - hit.fetchedAt < ttlMs;
    const coolingDown = !hit.lastOk && now - hit.lastAttempt < retryMs;
    if (fresh || coolingDown) return toResult(hit);
  }

  let p = inflight.get(key) as Promise<T> | undefined;
  if (!p) {
    p = fetcher();
    inflight.set(key, p);
  }

  try {
    const data = await p;
    const entry: Entry<T> = { data, fetchedAt: Date.now(), lastAttempt: Date.now(), lastOk: true };
    store.set(key, entry);
    return toResult(entry);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const prev = store.get(key) as Entry<T> | undefined;
    if (prev) {
      prev.lastAttempt = Date.now();
      prev.lastOk = false;
      prev.error = msg;
      return toResult(prev);
    }
    store.set(key, { data: null as unknown as T, fetchedAt: 0, lastAttempt: Date.now(), lastOk: false, error: msg });
    return { data: null, status: 'DOWN', fetchedAt: null, error: msg };
  } finally {
    inflight.delete(key);
  }
}

function toResult<T>(e: Entry<T>): CacheResult<T> {
  if (e.fetchedAt === 0 || e.data === null) {
    return { data: null, status: 'DOWN', fetchedAt: null, error: e.error };
  }
  return {
    data: e.data,
    status: e.lastOk ? 'LIVE' : 'CACHED',
    fetchedAt: e.fetchedAt,
    error: e.lastOk ? undefined : e.error,
  };
}

export const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

export async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 10_000): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      signal: ctrl.signal,
      cache: 'no-store',
      headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', ...(init.headers ?? {}) },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
    return res;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw new Error(`Timeout after ${timeoutMs}ms (${new URL(url).host})`);
    throw err;
  } finally {
    clearTimeout(t);
  }
}

export async function fetchJson<T = unknown>(url: string, init?: RequestInit, timeoutMs?: number): Promise<T> {
  const res = await fetchWithTimeout(url, init, timeoutMs);
  return (await res.json()) as T;
}
