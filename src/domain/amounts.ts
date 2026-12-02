// Exact token amounts. Raw amounts are BigInt in the token's smallest unit; JSON carries them as
// decimal strings. Nothing here goes through JS Number.
import Decimal from 'decimal.js';

export const D = Decimal.clone({ precision: 80, rounding: Decimal.ROUND_HALF_EVEN, toExpNeg: -100, toExpPos: 100 });
export type Dec = InstanceType<typeof D>;

export const MAX_INPUT_LENGTH = 64;
export const MAX_RAW_DIGITS = 40;

export type ParseError = 'empty' | 'too-long' | 'invalid-format' | 'too-many-decimals';
export type ParseResult = { ok: true; raw: bigint } | { ok: false; error: ParseError };

/** Parse a human amount ("12.5") into raw units for a token with `decimals`. No exponent, sign, comma or spaces inside. */
export function parseHumanAmount(input: string, decimals: number): ParseResult {
  const s = input.trim();
  if (s === '') return { ok: false, error: 'empty' };
  if (s.length > MAX_INPUT_LENGTH) return { ok: false, error: 'too-long' };
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return { ok: false, error: 'invalid-format' };
  const whole = m[1] ?? '0';
  const frac = m[2] ?? '';
  if (frac.length > decimals) return { ok: false, error: 'too-many-decimals' };
  const raw = BigInt(whole + frac.padEnd(decimals, '0'));
  return { ok: true, raw };
}

/** Parse a raw amount string coming from JSON / an API. */
export function parseRaw(s: unknown): bigint | null {
  if (typeof s !== 'string' || !/^\d{1,40}$/.test(s)) return null;
  return BigInt(s);
}

/** Exact decimal string of a raw amount (no rounding; trailing zeros trimmed). */
export function formatRaw(raw: bigint, decimals: number): string {
  const neg = raw < 0n;
  const abs = neg ? -raw : raw;
  const s = abs.toString().padStart(decimals + 1, '0');
  const whole = decimals > 0 ? s.slice(0, -decimals) : s;
  const frac = decimals > 0 ? s.slice(-decimals).replace(/0+$/, '') : '';
  const w = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-' : '') + (frac ? `${w}.${frac}` : w);
}

export function rawToDecimal(raw: bigint, decimals: number): Dec {
  return new D(raw.toString()).div(new D(10).pow(decimals));
}

/** ceil(x) for a non-negative Decimal, as BigInt. */
export function ceilToBigInt(x: Dec): bigint {
  return BigInt(x.ceil().toFixed(0));
}
export function floorToBigInt(x: Dec): bigint {
  return BigInt(x.floor().toFixed(0));
}

/** A price or ratio string → Decimal, or null when not a finite number. */
export function toDec(v: unknown): Dec | null {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return null;
    return new D(v.toString());
  }
  if (typeof v === 'string' && /^-?\d+(\.\d+)?(e[-+]?\d+)?$/i.test(v.trim())) return new D(v.trim());
  return null;
}

/** The single place where a percent entered by a person becomes a ratio. */
export function percentToRatio(percent: string): Dec | null {
  const s = percent.trim();
  if (!/^\d{1,3}(\.\d{1,4})?$/.test(s)) return null;
  return new D(s).div(100);
}
export function ratioToPercentString(r: Dec, dp = 2): string {
  return r.mul(100).toDecimalPlaces(dp, Decimal.ROUND_HALF_EVEN).toFixed(dp);
}
