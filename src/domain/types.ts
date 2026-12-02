// Internal model. JSON-safe: raw amounts are decimal strings, times are ISO strings.
export type Mode = 'live' | 'sample' | 'sample-missing-price';
export type Phase = 'initial' | 'refresh';

export type AttributeStatus = 'supported' | 'unsupported' | 'frozen';

export type TokenAccountRow = {
  pubkey: string;
  mint: string;
  program: 'spl-token' | 'token-2022';
  raw: string;
  decimals: number;
  state: 'initialized' | 'frozen' | string;
};

export type MintInfo = {
  mint: string;
  program: 'spl-token' | 'token-2022' | 'other';
  decimals: number;
  supply: string;
  extensions: string[];
};

export type AssetHolding = {
  network: 'solana-mainnet';
  kind: 'spl-token' | 'native-sol';
  mint: string | null; // null for native SOL
  symbol: string;
  name: string;
  decimals: number;
  raw: string; // available balance (frozen accounts excluded)
  frozenRaw: string;
  accounts: number;
  largestAccountRaw: string; // a swap draws on one account: sells are capped at this
  attribute: AttributeStatus;
  reason: string | null; // why unsupported/frozen, or a note
  candidate: boolean;
};

export type Coverage = {
  usdc: 'confirmed' | 'unknown';
  allHoldings: 'complete' | 'partial' | 'unknown';
  notes: string[];
};

export type BalanceSnapshot = {
  id: string;
  mode: Mode;
  owner: string;
  slot: number | null;
  commitment: string | null;
  fetchedAt: string;
  source: string;
  usdcRaw: string | null; // canonical USDC only; null = not confirmed
  holdings: AssetHolding[];
  coverage: Coverage;
};

export type ReferencePrice = {
  mint: string;
  usd: string | null; // USD per 1 whole token, decimal string
  unit: 'usd-per-whole-token';
  sourceAsOf: string | null; // provider time if stated
  sourceAsOfMeaning: string | null;
  fetchedAt: string;
  source: string;
  status: 'ok' | 'price-missing' | 'error';
  error?: string;
};

export type QuoteFailureCode =
  | 'no-route' | 'rate-limited' | 'timeout' | 'upstream-error' | 'bad-request' | 'auth'
  | 'invalid-response' | 'not-recorded' | 'cancelled' | 'network';

export type QuoteSnapshot = {
  appRequestId: string;
  providerRequestId: string | null;
  inputMint: string;
  outputMint: string;
  inRaw: string;
  outRaw: string; // Q
  minOutRaw: string; // L
  slippageBpsRequested: number;
  slippageBpsReturned: number;
  router: string | null;
  routeLabels: string[];
  priceImpact: { value: number; unit: 'percentage-points' } | null;
  fee: { feeBps: number | null; feeMint: string | null; platformFeeRaw: string | null; netOfFee: 'confirmed' };
  solCosts: { signatureLamports: number | null; prioritizationLamports: number | null; rentLamports: number | null; note: string };
  fetchedAt: string;
  expireAt: string | null;
  source: string;
};

export type QuoteResult =
  | { ok: true; amount: string; quote: QuoteSnapshot }
  | { ok: false; amount: string; code: QuoteFailureCode; message: string; retryable: boolean; at: string };

export type RunMeta = {
  mode: Mode;
  source: string;
  requests: number;
  retries: number;
  durationMs: number;
  recordedAt?: string;
};
