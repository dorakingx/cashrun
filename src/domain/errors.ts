// Provider failures → distinct reasons and retry policy (N09).
import type { QuoteFailureCode } from './types';

export type ProviderFailure = { code: QuoteFailureCode | 'price-missing' | 'plan-restricted'; retry: boolean; message: string };

export function classifyFailure(provider: 'jupiter' | 'coingecko' | 'rpc', f: { status?: number; body?: unknown; timeout?: boolean; network?: boolean }): ProviderFailure {
  if (f.timeout) return { code: 'timeout', retry: true, message: `${provider}: timed out` };
  if (f.network) return { code: 'network', retry: true, message: `${provider}: network error` };
  const s = f.status ?? 0;
  const text = JSON.stringify(f.body ?? '').toLowerCase();
  if (s === 429) return { code: 'rate-limited', retry: true, message: `${provider}: rate limited` };
  if (s >= 500) return { code: 'upstream-error', retry: true, message: `${provider}: provider error ${s}` };
  if (s === 401 || s === 403) return { code: 'auth', retry: false, message: `${provider}: not authorised (${s})` };
  if (provider === 'coingecko' && text.includes('10005')) return { code: 'plan-restricted', retry: false, message: 'coingecko: endpoint not in plan' };
  if (provider === 'jupiter' && s === 400 && (text.includes('route') || text.includes('failed to get quotes'))) return { code: 'no-route', retry: false, message: 'No route found for this amount' };
  if (s >= 400) return { code: 'bad-request', retry: false, message: `${provider}: request rejected (${s})` };
  return { code: 'invalid-response', retry: false, message: `${provider}: unexpected response` };
}

export const FAILURE_TEXT: Record<string, string> = {
  'no-route': 'No route found for this amount — try another amount or asset. This does not mean the token cannot be sold.',
  'rate-limited': 'Provider rate limit reached — retry in a moment.',
  timeout: 'The provider did not answer in time — retry.',
  'upstream-error': 'The provider returned an error — retry.',
  network: 'Network error — retry.',
  'bad-request': 'The provider rejected the request.',
  auth: 'The provider rejected the API key or plan.',
  'invalid-response': 'The quote did not match the request and was rejected.',
  'not-recorded': 'This amount is not in the recorded snapshot. Use live data or the default settings.',
  cancelled: 'Cancelled because the inputs changed.',
  'price-missing': 'Reference price missing.',
};
