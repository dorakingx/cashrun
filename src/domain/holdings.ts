// Turn token accounts + mint infos into holdings with attributes, coverage and canonical USDC.
import { USDC_MINT, USDC_DECIMALS, VERIFIED_BY_MINT, WSOL_MINT } from './assets';
import type { AssetHolding, MintInfo, TokenAccountRow } from './types';

const UNSUPPORTED_EXTENSIONS = new Set([
  'transferFeeConfig', 'scaledUiAmountConfig', 'interestBearingConfig', 'transferHook',
  'permanentDelegate', 'nonTransferable', 'defaultAccountState', 'confidentialTransferMint', 'pausableConfig',
]);

export type AttributeInput = {
  program: 'spl-token' | 'token-2022' | 'other';
  extensions: string[];
  state: string;
  decimals: number;
  supply: string;
  verifiedMint: boolean;
  expectedDecimals?: number;
};

/** Classify one token/mint pair. Frozen is about the account; the rest about the mint. */
export function classifyAttributes(a: AttributeInput): { status: 'supported' | 'unsupported' | 'frozen'; reason: string | null } {
  if (a.program === 'token-2022') {
    const ext = a.extensions.filter((e) => UNSUPPORTED_EXTENSIONS.has(e));
    return { status: 'unsupported', reason: ext.length ? `Token-2022 with ${ext.join(', ')} — not supported` : 'Token-2022 — not verified in this version' };
  }
  if (a.program !== 'spl-token') return { status: 'unsupported', reason: 'Unknown token program' };
  if (a.decimals === 0 && a.supply === '1') return { status: 'unsupported', reason: 'NFT-like (supply 1, 0 decimals) — not a fungible token' };
  if (!a.verifiedMint) return { status: 'unsupported', reason: 'Not in the verified token list (LP, vesting or unknown tokens are not treated as sellable)' };
  if (a.expectedDecimals !== undefined && a.expectedDecimals !== a.decimals) return { status: 'unsupported', reason: `Decimals on-chain (${a.decimals}) differ from the verified list (${a.expectedDecimals})` };
  if (a.state === 'frozen') return { status: 'frozen', reason: 'Token account is frozen — not available' };
  if (a.state !== 'initialized') return { status: 'unsupported', reason: `Account state ${a.state}` };
  return { status: 'supported', reason: null };
}

/** Canonical USDC on Solana only. Same symbol on another mint or network never counts (N01). */
export function canonicalUsdc(rows: { network: string; mint: string; raw: string; decimals: number }[]): bigint {
  let c = 0n;
  for (const r of rows) {
    if (r.network === 'solana' || r.network === 'solana-mainnet') {
      if (r.mint === USDC_MINT && r.decimals === USDC_DECIMALS) c += BigInt(r.raw);
    }
  }
  return c;
}

/** Build holdings from token accounts (deduped by account pubkey), mint infos and native lamports (N11). */
export function buildHoldings(accounts: TokenAccountRow[], mints: Map<string, MintInfo>, nativeLamports: string | null): {
  holdings: AssetHolding[];
  usdcRaw: string;
  duplicates: number;
} {
  const seen = new Set<string>();
  let duplicates = 0;
  const byMint = new Map<string, { avail: bigint; frozen: bigint; accounts: number; largest: bigint; rows: TokenAccountRow[] }>();
  for (const a of accounts) {
    if (seen.has(a.pubkey)) { duplicates++; continue; }
    seen.add(a.pubkey);
    const e = byMint.get(a.mint) ?? { avail: 0n, frozen: 0n, accounts: 0, largest: 0n, rows: [] };
    e.accounts++;
    e.rows.push(a);
    if (a.state === 'frozen') e.frozen += BigInt(a.raw); else if (a.state === 'initialized') { e.avail += BigInt(a.raw); if (BigInt(a.raw) > e.largest) e.largest = BigInt(a.raw); }
    byMint.set(a.mint, e);
  }
  const holdings: AssetHolding[] = [];
  let usdcRaw = 0n;
  for (const [mint, e] of byMint) {
    const info = mints.get(mint);
    const first = e.rows[0]!;
    const verified = VERIFIED_BY_MINT.get(mint);
    if (mint === USDC_MINT && first.program === 'spl-token' && first.decimals === USDC_DECIMALS) usdcRaw += e.avail;
    const allFrozen = e.avail === 0n && e.frozen > 0n;
    const cls = classifyAttributes({
      program: info?.program ?? first.program,
      extensions: info?.extensions ?? [],
      state: allFrozen ? 'frozen' : 'initialized',
      decimals: info?.decimals ?? first.decimals,
      supply: info?.supply ?? '',
      verifiedMint: !!verified,
      expectedDecimals: verified?.decimals,
    });
    const notes: string[] = [];
    if (cls.reason) notes.push(cls.reason);
    if (e.frozen > 0n && !allFrozen) notes.push('Part of the balance is in a frozen account and is excluded');
    if (e.accounts > 1) notes.push(`${e.accounts} token accounts for this mint; sales are capped at the largest single account`);
    if (!info) notes.push('Mint account not read');
    holdings.push({
      network: 'solana-mainnet', kind: 'spl-token', mint,
      symbol: mint === USDC_MINT ? 'USDC' : verified?.symbol ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`,
      name: mint === USDC_MINT ? 'USD Coin (canonical)' : verified?.name ?? 'Unverified token',
      decimals: info?.decimals ?? first.decimals,
      raw: e.avail.toString(), frozenRaw: e.frozen.toString(), accounts: e.accounts, largestAccountRaw: e.largest.toString(),
      attribute: mint === USDC_MINT ? 'supported' : cls.status,
      reason: notes.length ? notes.join('. ') : null,
      candidate: mint !== USDC_MINT && cls.status === 'supported' && e.avail > 0n && !!info,
    });
  }
  if (nativeLamports !== null) {
    holdings.push({
      network: 'solana-mainnet', kind: 'native-sol', mint: null, symbol: 'SOL', name: 'Native SOL', decimals: 9,
      raw: nativeLamports, frozenRaw: '0', accounts: 1, largestAccountRaw: nativeLamports, attribute: 'unsupported',
      reason: 'Native SOL is not a sale candidate in this version (no verified reserve rule). wSOL is listed separately.',
      candidate: false,
    });
  }
  holdings.sort((a, b) => Number(b.candidate) - Number(a.candidate) || a.symbol.localeCompare(b.symbol));
  return { holdings, usdcRaw: usdcRaw.toString(), duplicates };
}

export const isWsol = (mint: string | null) => mint === WSOL_MINT;
