// Visual language for CashRun: one icon set (Lucide, ISC licence), coin badges, bars on a shared USDC scale,
// a swap card, a freshness ring. Every picture has a text alternative; status = icon + colour + short word.
import Decimal from 'decimal.js';
import { ArrowUpToLine, Ban, Check, CircleHelp, CircleSlash, Clock3, LoaderCircle, Lock, Minus, TriangleAlert, X } from 'lucide-react';
import { rawToDecimal } from '@/domain/amounts';
import { USDC_DECIMALS } from '@/domain/assets';

export type Status = 'ok' | 'overmax' | 'almost' | 'short' | 'price' | 'rules' | 'unknown' | 'stale' | 'kept' | 'notcompared' | 'nothing' | 'fix' | 'pending' | 'failed';
export type Tone = 'ok' | 'bad' | 'unknown' | 'stale' | 'idle' | 'warn';

export const STATUS: Record<Status, { word: string; long: string; tone: Tone }> = {
  ok: { word: 'Covers it', long: 'Quote meets your conditions', tone: 'ok' },
  overmax: { word: 'Over max', long: 'Over your max sell: this amount breaks your holding rule now', tone: 'warn' },
  almost: { word: 'Almost', long: 'No match among the checked amounts: the minimum is just below what is still needed', tone: 'warn' },
  short: { word: 'Too small', long: 'No match among the checked amounts: the minimum is below what is still needed', tone: 'bad' },
  price: { word: 'Price too low', long: 'No match among the checked amounts: the gap to the CoinGecko price is above your limit', tone: 'bad' },
  rules: { word: 'Breaks rules', long: 'No match among the checked amounts: the amount breaks your holding rules', tone: 'bad' },
  unknown: { word: "Can't tell", long: 'Not enough data to assess', tone: 'unknown' },
  stale: { word: 'Old quote', long: 'Needs a fresh quote: data are older than the freshness limit', tone: 'stale' },
  kept: { word: 'Kept', long: 'Excluded by your settings: you keep all of it', tone: 'idle' },
  notcompared: { word: 'Not checked', long: 'Not compared in this run: only 3 tokens are compared per run', tone: 'idle' },
  nothing: { word: 'Nothing to sell', long: 'Your rules leave nothing to sell', tone: 'idle' },
  fix: { word: 'Fix rule', long: 'This token’s rule has an error', tone: 'bad' },
  pending: { word: 'Checking', long: 'Not checked yet', tone: 'idle' },
  failed: { word: 'Quote failed', long: 'The quote request failed', tone: 'unknown' },
};

export function StatusIcon({ s, size = 16 }: { s: Status; size?: number }) {
  const p = { size, strokeWidth: 2.75, 'aria-hidden': true } as const;
  switch (s) {
    case 'ok': return <Check {...p} />;
    case 'short': case 'price': case 'rules': return <X {...p} />;
    case 'almost': return <Minus {...p} />;
    case 'unknown': return <CircleHelp {...p} />;
    case 'stale': return <Clock3 {...p} />;
    case 'kept': return <Lock {...p} />;
    case 'overmax': return <ArrowUpToLine {...p} />;
    case 'notcompared': return <CircleSlash {...p} />;
    case 'nothing': return <Ban {...p} />;
    case 'fix': case 'failed': return <TriangleAlert {...p} />;
    case 'pending': return <LoaderCircle {...p} className="spin" />;
    default: return <Clock3 {...p} />;
  }
}

export function Badge({ s, big = false }: { s: Status; big?: boolean }) {
  return <span className={`badge ${STATUS[s].tone}${big ? ' big' : ''}`} title={STATUS[s].long}><StatusIcon s={s} size={big ? 16 : 14} /><span>{STATUS[s].word}</span><span className="sr">. {STATUS[s].long}</span></span>;
}

const RM = { floor: Decimal.ROUND_DOWN, ceil: Decimal.ROUND_UP, round: Decimal.ROUND_HALF_EVEN } as const;
/** Readable token amount: few digits, rounding direction chosen by the caller; exact values live in Details. */
export function approx(raw: bigint, decimals: number, mode: keyof typeof RM = 'round'): string {
  const d = rawToDecimal(raw, decimals);
  const places = d.abs().gte(1000) ? 0 : d.abs().gte(10) ? 2 : d.abs().gte(1) ? 3 : 4;
  const [w, f] = d.toDecimalPlaces(places, RM[mode]).toFixed().split('.');
  return (w ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f ? `.${f}` : '');
}
export const usd = (raw: bigint, mode: keyof typeof RM = 'round', dp = 2) => {
  const [w, f] = rawToDecimal(raw, USDC_DECIMALS).toDecimalPlaces(dp, RM[mode]).toFixed(dp).split('.');
  return `${(w ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${f ? `.${f}` : ''}`;
};

function hue(mint: string): number { let h = 0; for (let i = 0; i < mint.length; i++) h = (h * 31 + mint.charCodeAt(i)) % 360; return h; }

const PALETTE: Record<string, string> = { JUP: '#0f8f7e', JTO: '#3f7a4c', BONK: '#c96f1c', wSOL: '#6c3fc4', PYTH: '#7a3db8', WIF: '#a8743a', RAY: '#3657c9', W: '#222' };
export function TokenCoin({ mint, symbol, size = 36 }: { mint: string; symbol: string; size?: number }) {
  const fill = PALETTE[symbol] ?? `hsl(${hue(mint)} 55% 42%)`;
  const label = symbol.replace(/[^A-Za-z]/g, '').slice(0, 2).replace(/^(.)(.)$/, (_, a: string, b: string) => a.toUpperCase() + b.toLowerCase()) || '?';
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className="coin">
      <circle cx="20" cy="20" r="20" fill={fill} />
      <circle cx="20" cy="20" r="19" fill="none" stroke="rgba(255,255,255,.55)" strokeWidth="1.5" />
      <text x="20" y="25.5" textAnchor="middle" fontSize="15" fontWeight="800" fill="#fff" fontFamily="-apple-system, sans-serif">{label}</text>
    </svg>
  );
}
export function UsdcCoin({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className="coin">
      <circle cx="20" cy="20" r="20" fill="#2775ca" />
      <circle cx="20" cy="20" r="14" fill="none" stroke="#fff" strokeWidth="2" />
      <text x="20" y="26" textAnchor="middle" fontSize="16" fontWeight="800" fill="#fff" fontFamily="-apple-system, sans-serif">$</text>
    </svg>
  );
}

/** Goal ring: held + the selected sale toward the target. A ring (not a bar) so it never competes with the
 * token rows' USDC axis, where the "needed" line lives. Labelled directly beside it. */
export function GoalBar({ have, target, add, tone, addLabel, ghost }: { have: bigint; target: bigint; add?: { min: bigint; exp: bigint } | null; tone?: Tone; addLabel?: string; ghost?: bigint | null }) {
  const t = target > 0n ? target : 1n;
  const frac = (v: bigint) => Math.max(0, Math.min(1, rawToDecimal(v, 0).div(rawToDecimal(t, 0)).toNumber()));
  const desc = `You have ${usd(have, 'floor', 0)} of ${usd(target, 'round', 0)} USDC.` + (add ? ` The selected sale adds at least ${usd(add.min, 'floor', 0)}, about ${usd(add.exp, 'round', 0)} — ${tone === 'ok' ? 'reaches the target' : tone === 'bad' ? 'does not reach the target' : 'not confirmed'}.` : '');
  const r = 26; const c = 2 * Math.PI * r;
  const h = frac(have); const extra = add ? frac(have + add.min) - h : ghost != null ? frac(have + ghost) - h : 0;
  const arc = (from: number, len: number, cls: string, w = 9) => len > 0 && <circle className={cls} cx="32" cy="32" r={r} fill="none" strokeWidth={w} strokeDasharray={`${len * c} ${c}`} strokeDashoffset={-from * c} transform="rotate(-90 32 32)" />;
  return (
    <div className="goalbar ring" role="img" aria-label={desc}>
      <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="9" className="goal-rest" />
        {arc(0, h, 'goal-have')}
        {arc(h, extra, add ? `goal-add ${tone ?? 'unknown'}` : 'goal-ghost', add && tone !== 'unknown' ? 9 : 3)}
      </svg>
      <div className="goal-legend" aria-hidden="true">
        <span><i className="sw have" />{usd(have, 'floor', 0)} held · target {usd(target, 'round', 0)}</span>
        {addLabel && <span className={`goal-add-lbl ${tone ?? ''}`}>{tone === 'ok' ? <Check size={18} strokeWidth={3} /> : tone === 'bad' ? <X size={18} strokeWidth={3} /> : tone === 'warn' ? <ArrowUpToLine size={18} /> : tone === 'stale' ? <Clock3 size={18} /> : <CircleHelp size={18} />}{addLabel}</span>}
      </div>
    </div>
  );
}

export type Marker = { key: string; at: bigint | null; exp: bigint | null; s: Status; label: string; selected: boolean; caption?: string; rep?: boolean; muted?: boolean };

/** Proceeds bar on one USDC scale shared by every token. Markers = checked amounts placed at the USDC you
 * would get at least; the tick = what is still needed (left of it is short). */
export function ProceedsBar({ markers, need, scale, onPick, dim = false }: { markers: Marker[]; need: bigint | null; scale: bigint; onPick: (k: string) => void; dim?: boolean }) {
  const p = (v: bigint) => Math.max(0, Math.min(100, rawToDecimal(v, 0).div(rawToDecimal(scale > 0n ? scale : 1n, 0)).mul(100).toNumber()));
  const placed = markers.filter((m) => m.at !== null).map((m) => ({ ...m, x: p(m.at!), lane: 0 })).sort((a, b) => a.x - b.x);
  const sel = placed.find((m) => m.selected) ?? placed.find((m) => m.rep) ?? [...placed].reverse().find((m) => m.s === 'ok') ?? placed[placed.length - 1];
  // the shown (selected/representative) marker always sits on the bar with its label below; any other marker
  // that would collide with it moves to the lane above, so no label is ever covered and x stays exact
  // minor dots stay on the track; one that would sit under the shown marker slides just beside it along the
  // track (its exact amount stays in its label), so every checked amount remains visible and tappable
  const GAP = 7;
  const side = placed.filter((m) => m !== sel && sel && Math.abs(m.x - sel.x) < GAP);
  // a nudged dot never crosses the needed line: if moving it would put it on the wrong side, it goes to the
  // other side of the shown marker instead (or stays put, drawn smaller under the label row)
  const nx = need !== null ? p(need) : null;
  side.forEach((m, i) => {
    const dir = m.x >= sel!.x ? 1 : -1;
    const covers = need !== null && m.at! >= need;
    const ok = (x: number) => nx === null || (covers ? x >= nx : x < nx);
    const a1 = sel!.x + GAP * (i + 1) * dir; const a2 = sel!.x - GAP * (i + 1) * dir;
    m.x = ok(a1) ? a1 : ok(a2) ? a2 : m.x;
  });
  const t = sel ? STATUS[sel.s].tone : 'idle';
  return (
    <div className={`pbar${dim ? ' dim' : ''}`}>
      <div className="pbar-track" aria-hidden="true">
        {sel && p(sel.at!) >= 4 && <div className={`pbar-fill ${t}`} style={{ width: `${p(sel.at!)}%` }} />}
        {sel && sel.exp !== null && <div className={`pbar-est ${t}`} style={{ left: `${p(sel.at!)}%`, width: `${Math.max(0.5, p(sel.exp) - p(sel.at!))}%` }} />}
        {need !== null && <div className="pbar-need" style={{ left: `${p(need)}%` }} />}
      </div>
      {placed.map((m) => (
        <button key={m.key} type="button" className={`mk ${STATUS[m.s].tone}${m.selected ? ' sel' : ''}${m !== sel ? ' minor' : ''}${m !== sel && (t === 'unknown' || t === 'stale') ? ' muted' : ''}`} data-covers={need !== null && m.at! >= need ? '1' : '0'} style={{ left: `${Math.max(1, Math.min(99, m.x))}%` }} onClick={() => onPick(m.key)} aria-pressed={m.selected} aria-label={m.label} title={m.label}>
          <StatusIcon s={m.s} size={14} />
          {m === sel && m.caption && <span className="mk-cap" aria-hidden="true">{m.caption}</span>}
        </button>
      ))}
    </div>
  );
}

/** Freshness ring: share of the 30 s window that is left. */
export function FreshRing({ age, limit, size = 22 }: { age: number; limit: number; size?: number }) {
  const left = Math.max(0, Math.min(1, 1 - age / limit));
  const r = 8; const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden="true" className={`ring ${left > 0 ? '' : 'old'}`}>
      <circle cx="11" cy="11" r={r} fill="none" stroke="var(--line)" strokeWidth="3" />
      <circle cx="11" cy="11" r={r} fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray={`${c * left} ${c}`} transform="rotate(-90 11 11)" strokeLinecap="round" />
    </svg>
  );
}

/** Empty state: the best bar stops before the flag. */
export function NoMatchArt() {
  return (
    <svg viewBox="0 0 160 64" width="160" height="64" aria-hidden="true">
      <rect x="6" y="26" width="128" height="14" rx="7" fill="var(--surface-2)" stroke="var(--line)" />
      <rect x="6" y="26" width="62" height="14" rx="7" fill="var(--bad)" opacity=".8" />
      <path d="M74 33h48" stroke="var(--muted)" strokeWidth="2.5" strokeDasharray="4 4" />
      <line x1="134" x2="134" y1="14" y2="52" stroke="var(--ink)" strokeWidth="3" />
      <text x="137" y="16" fontSize="15">🏁</text>
    </svg>
  );
}

/** Start illustration only (no decorative art on working screens). */
export function HeroArt() {
  return (
    <svg viewBox="0 0 320 110" className="hero-art" role="img" aria-label="Several token coins, an arrow, and a USDC bar that reaches a finish flag">
      <circle cx="44" cy="36" r="22" fill="hsl(150 58% 44%)" /><circle cx="78" cy="70" r="22" fill="hsl(28 75% 52%)" /><circle cx="34" cy="88" r="15" fill="hsl(265 50% 55%)" />
      <path d="M120 58h60M170 47l12 11-12 11" fill="none" stroke="var(--muted)" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="204" y="50" width="100" height="18" rx="9" fill="var(--surface-2)" stroke="var(--line)" />
      <rect x="204" y="50" width="92" height="18" rx="9" fill="#2775ca" />
      <line x1="296" x2="296" y1="34" y2="84" stroke="var(--ink)" strokeWidth="3" />
      <text x="298" y="32" fontSize="18">🏁</text>
    </svg>
  );
}

/** Share of a holding before → after against the max-sell cap. */
export function ShareBar({ before, after, cap }: { before: number; after: number; cap: number }) {
  const x = (v: number) => Math.max(0, Math.min(100, v));
  return (
    <div className="sharebar" role="img" aria-label={`Share of your holding: ${before}% before, ${after}% now; your max is ${cap}%`}>
      <div className="sb-track"><div className="sb-before" style={{ width: `${x(before)}%` }} /><div className={`sb-after${after > cap ? ' over' : ''}`} style={{ width: `${x(after)}%` }} /><div className="sb-cap" style={{ left: `${x(cap)}%` }} /></div>
      <div className="sb-lbl" aria-hidden="true"><span>{before}% → <b>{after}%</b></span><span className="sb-cap-lbl" style={{ left: `${x(cap)}%` }}>max {cap}%</span></div>
    </div>
  );
}
