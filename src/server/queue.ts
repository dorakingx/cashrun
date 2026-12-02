// One shared queue per provider for the whole server process: spacing between requests,
// first try + at most one retry (429 / 5xx / timeout / network only), per-request timeout,
// cancellation while waiting. No SDK, no hidden retries.
import { classifyFailure, type ProviderFailure } from '@/domain/errors';

export type Provider = 'jupiter' | 'coingecko' | 'rpc';
export const TIMEOUT_MS = 8000;
const MAX_RETRY_WAIT_MS = 6000;

function spacingFor(p: Provider): number {
  if (p === 'jupiter') return process.env.JUPITER_API_KEY ? 1000 : 2000;
  if (p === 'coingecko') return process.env.COINGECKO_API_KEY ? 150 : 2500;
  return 150;
}

const lastStart = new Map<Provider, number>();
const tails = new Map<Provider, Promise<void>>();

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(new DOMException('aborted', 'AbortError'));
  const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
  const onAbort = () => { clearTimeout(t); reject(new DOMException('aborted', 'AbortError')); };
  signal?.addEventListener('abort', onAbort, { once: true });
});

/** Wait for this provider's slot. Slots are handed out in order across all callers. */
async function acquire(p: Provider, signal?: AbortSignal): Promise<void> {
  const prev = tails.get(p) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((r) => (release = r));
  tails.set(p, prev.then(() => mine));
  try {
    await prev;
    const wait = Math.max(0, (lastStart.get(p) ?? 0) + spacingFor(p) - Date.now());
    if (wait) await sleep(wait, signal);
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    lastStart.set(p, Date.now());
  } finally {
    release();
  }
}

export type FetchOutcome<T> =
  | { ok: true; data: T; status: number; headers: Headers; attempts: number }
  | { ok: false; failure: ProviderFailure; attempts: number; status?: number };

export type Counter = { requests: number; retries: number };

export async function providerFetch<T = unknown>(p: Provider, url: string, init: RequestInit, opts: { signal?: AbortSignal; counter?: Counter } = {}): Promise<FetchOutcome<T>> {
  let attempts = 0;
  let last: FetchOutcome<T> | null = null;
  while (attempts < 2) {
    if (opts.signal?.aborted) return { ok: false, failure: { code: 'cancelled', retry: false, message: 'cancelled' }, attempts };
    try {
      await acquire(p, opts.signal);
    } catch {
      return { ok: false, failure: { code: 'cancelled', retry: false, message: 'cancelled' }, attempts };
    }
    attempts++;
    if (opts.counter) { opts.counter.requests++; if (attempts > 1) opts.counter.retries++; }
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal, cache: 'no-store' });
    } catch (e) {
      if (opts.signal?.aborted) return { ok: false, failure: { code: 'cancelled', retry: false, message: 'cancelled' }, attempts };
      const isTimeout = timeout.aborted || (e as Error)?.name === 'TimeoutError';
      last = { ok: false, failure: classifyFailure(p, isTimeout ? { timeout: true } : { network: true }), attempts };
      continue;
    }
    let body: unknown = null;
    try { body = await res.json(); } catch { body = null; }
    if (res.ok) return { ok: true, data: body as T, status: res.status, headers: res.headers, attempts };
    const failure = classifyFailure(p, { status: res.status, body });
    last = { ok: false, failure, attempts, status: res.status };
    if (!failure.retry || attempts >= 2) break;
    // honour the provider's wait hint within budget
    const ra = Number(res.headers.get('retry-after'));
    const reset = Number(res.headers.get('x-ratelimit-reset'));
    let wait = spacingFor(p);
    if (Number.isFinite(ra) && ra > 0) wait = ra * 1000;
    else if (Number.isFinite(reset) && reset > 0) wait = reset * 1000 - Date.now();
    if (wait > MAX_RETRY_WAIT_MS) break; // not worth holding the user; report and let them retry
    try { await sleep(Math.max(0, wait), opts.signal); } catch { return { ok: false, failure: { code: 'cancelled', retry: false, message: 'cancelled' }, attempts }; }
  }
  return last ?? { ok: false, failure: { code: 'network', retry: true, message: 'no response' }, attempts };
}
