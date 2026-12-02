// Identity of assets: network + mint (+ explicit asset kind for native SOL).
// The verified list holds classic-SPL fungible tokens whose decimals and program were read on-chain
// on 2026-12-02 (docs/api-contracts.md §6). Decimals are re-checked at runtime; a mismatch makes the
// asset unsupported for that run.

export const NETWORK = 'solana-mainnet' as const;
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const USDC_DECIMALS = 6;
export const WSOL_MINT = 'So11111111111111111111111111111111111111112';
export const SPL_TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

export type VerifiedAsset = { mint: string; symbol: string; name: string; decimals: number };

export const VERIFIED_ASSETS: VerifiedAsset[] = [
  { mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', symbol: 'JUP', name: 'Jupiter', decimals: 6 },
  { mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', symbol: 'BONK', name: 'Bonk', decimals: 5 },
  { mint: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', symbol: 'JTO', name: 'Jito', decimals: 9 },
  { mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', symbol: 'PYTH', name: 'Pyth Network', decimals: 6 },
  { mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', symbol: 'WIF', name: 'dogwifhat', decimals: 6 },
  { mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', symbol: 'RAY', name: 'Raydium', decimals: 6 },
  { mint: '85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ', symbol: 'W', name: 'Wormhole', decimals: 6 },
  { mint: WSOL_MINT, symbol: 'wSOL', name: 'Wrapped SOL (token account)', decimals: 9 },
];

export const VERIFIED_BY_MINT = new Map(VERIFIED_ASSETS.map((a) => [a.mint, a]));

export const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export function isAddress(s: unknown): s is string {
  return typeof s === 'string' && BASE58.test(s);
}

export function solscanToken(mint: string): string {
  return `https://solscan.io/token/${mint}`;
}

export const MAX_CANDIDATE_ASSETS = 3;
export const MAX_AMOUNTS_PER_ASSET = 3;
