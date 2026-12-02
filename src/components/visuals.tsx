// Small illustrations drawn from real numbers. Every picture has a text alternative.
import Decimal from 'decimal.js';
import { rawToDecimal } from '@/domain/amounts';
import { USDC_DECIMALS } from '@/domain/assets';

export type Verdict = 'meets' | 'fail' | 'unknown' | 'stale' | 'idle' | 'pending';

/** Readable amount: rounded for reading, with the rounding direction chosen by the caller. */
export function approx(raw: bigint, decimals: number, dp = 2, mode: 'floor' | 'ceil' | 'round' = 'round'): string {
  const r = mode === 'floor' ? Decimal.ROUND_DOWN : mode === 'ceil' ? Decimal.ROUND_UP : Decimal.ROUND_HALF_EVEN;
  const d = rawToDecimal(raw, decimals);
  const places = d.abs().gte(1000) ? Math.min(dp, 2) : d.abs().lt(1) ? Math.max(dp, 4) : dp;
  const s = d.toDecimalPlaces(places, r).toFixed();
  const [w, f] = s.split('.');
  return (w ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f ? `.${f}` : '');
}
export const usd = (raw: bigint, mode: 'floor' | 'ceil' | 'round' = 'round') => {
  const r = mode === 'floor' ? Decimal.ROUND_DOWN : mode === 'ceil' ? Decimal.ROUND_UP : Decimal.ROUND_HALF_EVEN;
  const [w, f] = rawToDecimal(raw, USDC_DECIMALS).toDecimalPlaces(2, r).toFixed(2).split('.');
  return `${(w ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${f}`;
};

function hue(mint: string): number {
  let h = 0;
  for (let i = 0; i < mint.length; i++) h = (h * 31 + mint.charCodeAt(i)) % 360;
  return h;
}

export function TokenCoin({ mint, symbol, size = 40 }: { mint: string; symbol: string; size?: number }) {
  const h = hue(mint);
  const label = symbol.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase();
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" style={{ flex: 'none' }}>
      <circle cx="20" cy="20" r="19" fill={`hsl(${h} 55% 42%)`} />
      <circle cx="20" cy="20" r="15" fill="none" stroke="rgba(255,255,255,.35)" strokeWidth="1.5" />
      <text x="20" y="24.5" textAnchor="middle" fontSize={label.length > 3 ? 9 : 11} fontWeight="800" fill="#fff" fontFamily="-apple-system, sans-serif">{label}</text>
    </svg>
  );
}

export function UsdcCoin({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" style={{ flex: 'none' }}>
      <circle cx="20" cy="20" r="19" fill="#2775ca" />
      <text x="20" y="26" textAnchor="middle" fontSize="17" fontWeight="800" fill="#fff" fontFamily="-apple-system, sans-serif">$</text>
    </svg>
  );
}

export const VERDICT_ICON: Record<Verdict, string> = { meets: '✓', fail: '✕', unknown: '?', stale: '↻', idle: '–', pending: '…' };

export function Chip({ v, children }: { v: Verdict; children: React.ReactNode }) {
  return <span className={`chip ${v}`}><span aria-hidden="true">{VERDICT_ICON[v]}</span> {children}</span>;
}

/** Goal bar: USDC you have, what is still needed, and (optionally) what the selected sale adds. */
export function GoalBar({ have, target, addMin, addExp }: { have: bigint; target: bigint; addMin?: bigint | null; addExp?: bigint | null }) {
  const top = [target, have + (addExp ?? 0n), have + (addMin ?? 0n)].reduce((m, x) => (x > m ? x : m), 1n);
  const pct = (v: bigint) => Math.max(0, Math.min(100, rawToDecimal(v, 0).div(rawToDecimal(top, 0)).mul(100).toNumber()));
  const covers = addMin != null && have + addMin >= target;
  const desc = `You have ${usd(have, 'floor')} of ${usd(target)} USDC.` + (addMin != null ? ` With the selected sale: at least ${usd(have + addMin, 'floor')} USDC, ${covers ? 'which reaches' : 'which does not reach'} the target.` : '');
  return (
    <div className="goalbar" role="img" aria-label={desc}>
      <div className="goal-track">
        <div className="goal-have" style={{ width: `${pct(have)}%` }} />
        {addMin != null && <div className={`goal-add ${covers ? 'ok' : 'short'}`} style={{ left: `${pct(have)}%`, width: `${pct(have + addMin) - pct(have)}%` }} />}
        {addExp != null && <div className="goal-exp" style={{ left: `${pct(have + addExp)}%` }} />}
        <div className="goal-target" style={{ left: `${pct(target)}%` }}><span className="flag" aria-hidden="true">⚑</span></div>
      </div>
      <div className="goal-legend" aria-hidden="true">
        <span><i className="sw have" /> have</span>
        <span><i className="sw need" /> still needed</span>
        {addMin != null && <span><i className={`sw add ${covers ? 'ok' : 'short'}`} /> this sale, at least</span>}
        <span><i className="sw flag">⚑</i> target</span>
      </div>
    </div>
  );
}

/** Sell track: the balance as a bar, the part you allow to be sold, and dots for each checked amount. */
export function SellTrack({ balance, limit, dots, symbol, onPick, selected }: {
  balance: bigint; limit: bigint | null; symbol: string; selected?: string;
  dots: { amount: bigint; v: Verdict; label: string }[]; onPick?: (amount: bigint) => void;
}) {
  const p = (v: bigint) => (balance > 0n ? Math.max(0, Math.min(100, rawToDecimal(v, 0).div(rawToDecimal(balance, 0)).mul(100).toNumber())) : 0);
  // Keep dots at least GAP % apart so close amounts stay tappable (order kept; exact amounts are in labels).
  const GAP = 9;
  const pos = dots.map((d) => p(d.amount));
  for (let i = 1; i < pos.length; i++) if (pos[i]! - pos[i - 1]! < GAP) pos[i] = pos[i - 1]! + GAP;
  const over = (pos[pos.length - 1] ?? 0) - 100;
  if (over > 0) for (let i = pos.length - 1; i >= 0; i--) { pos[i] = Math.min(pos[i]!, 100 - (pos.length - 1 - i) * GAP); }
  return (
    <div className="track-wrap">
      <div className="track" aria-hidden="true">
        {limit !== null && <div className="track-sellable" style={{ width: `${p(limit)}%` }} />}
        {limit !== null && limit > 0n && <div className="track-limit" style={{ left: `${p(limit)}%` }} />}
      </div>
      {dots.map((d, i) => (
        <button key={d.amount.toString()} type="button" className={`dot ${d.v}${selected === d.amount.toString() ? ' sel' : ''}`} style={{ left: `${Math.max(0, pos[i]!)}%` }}
          onClick={() => onPick?.(d.amount)} aria-pressed={selected === d.amount.toString()} aria-label={d.label} title={d.label}>
          <span aria-hidden="true">{VERDICT_ICON[d.v]}</span>
        </button>
      ))}
      <div className="track-scale" aria-hidden="true"><span>sell →</span><span>keep {symbol}</span></div>
    </div>
  );
}

/** The trade as a picture: token out → USDC in, with the minimum and expected marks against what is needed. */
export function TradePicture({ mint, symbol, sell, need, min, exp }: { mint: string; symbol: string; sell: string; need: bigint | null; min: bigint; exp: bigint }) {
  const top = [need ?? 0n, exp, min].reduce((m, x) => (x > m ? x : m), 1n);
  const h = (v: bigint) => rawToDecimal(v, 0).div(rawToDecimal(top, 0)).mul(70).toNumber();
  const covers = need !== null && min >= need;
  return (
    <figure className="trade" role="img" aria-label={`Sell ${sell} ${symbol}; receive at least ${usd(min, 'floor')} USDC (expected ${usd(exp)}).${need !== null ? ` Still needed ${usd(need)} USDC: ${covers ? 'covered' : 'not covered'}.` : ''}`}>
      <div className="trade-side"><TokenCoin mint={mint} symbol={symbol} size={52} /><div className="trade-amt">−{sell}<small>{symbol}</small></div></div>
      <svg className="trade-arrow" viewBox="0 0 60 20" aria-hidden="true"><path d="M2 10h50M44 3l9 7-9 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <div className="trade-side">
        <svg width="70" height="100" viewBox="0 -14 70 100" aria-hidden="true">
          <rect x="6" y="8" width="58" height="74" rx="10" fill="var(--surface-2)" stroke="var(--line)" strokeWidth="2" />
          <rect x="8" y={80 - h(min)} width="54" height={h(min)} rx="6" fill={covers ? 'var(--ok)' : 'var(--bad)'} opacity=".85" />
          <line x1="4" x2="66" y1={80 - h(exp)} y2={80 - h(exp)} stroke="var(--q)" strokeWidth="3" strokeDasharray="5 4" />
          {need !== null && <line x1="0" x2="70" y1={80 - h(need)} y2={80 - h(need)} stroke="var(--ink)" strokeWidth="2" />}
          {need !== null && <text x="35" y={76 - h(need) - 6} textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--ink)" style={{ paintOrder: 'stroke', stroke: 'var(--surface)', strokeWidth: 3 }}>needed</text>}
        </svg>
        <div className="trade-amt">+{usd(min, 'floor')}<small>USDC at least<br />up to {usd(exp)} (estimate)</small></div>
      </div>
    </figure>
  );
}

/** Price-gap gauge: where the gap on the minimum output sits against your limit. */
export function GapGauge({ gap, limit }: { gap: Decimal | null; limit: Decimal | null }) {
  if (!gap || !limit) return <span className="gauge-na">unknown</span>;
  const max = Decimal.max(limit.mul(2), gap.abs().mul(1.2), new Decimal('0.005'));
  const x = (v: Decimal) => Math.max(0, Math.min(100, v.div(max).mul(100).toNumber()));
  const ok = gap.lte(limit);
  return (
    <span className="gauge" role="img" aria-label={`Gap ${gap.mul(100).toDecimalPlaces(2, Decimal.ROUND_UP).toFixed(2)}% vs limit ${limit.mul(100).toFixed(2)}%: ${ok ? 'within' : 'above'} limit`}>
      <span className="gauge-ok" style={{ width: `${x(limit)}%` }} />
      <span className={`gauge-mark ${ok ? 'ok' : 'bad'}`} style={{ left: `${x(Decimal.max(gap, 0))}%` }} />
    </span>
  );
}

/** Start illustration: several tokens flow into one USDC jar. */
export function HeroArt() {
  return (
    <svg viewBox="0 0 320 120" className="hero-art" role="img" aria-label="Several tokens on the left, an arrow, and a USDC jar filling up to a target line on the right">
      <circle cx="40" cy="38" r="20" fill="hsl(150 55% 42%)" /><circle cx="70" cy="70" r="20" fill="hsl(30 70% 50%)" /><circle cx="34" cy="86" r="16" fill="hsl(270 45% 50%)" />
      <path d="M110 62h70M170 52l12 10-12 10" fill="none" stroke="var(--muted)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="220" y="14" width="76" height="96" rx="14" fill="var(--surface)" stroke="var(--line)" strokeWidth="3" />
      <rect x="224" y="58" width="68" height="48" rx="10" fill="#2775ca" opacity=".85" />
      <line x1="214" x2="302" y1="34" y2="34" stroke="var(--target)" strokeWidth="3" strokeDasharray="6 4" />
      <text x="258" y="88" textAnchor="middle" fontSize="20" fontWeight="800" fill="#fff">$</text>
    </svg>
  );
}

/** Bullet graph on a scale shared by all cards: solid to the minimum, light to the expected (an estimate),
 * a tick at what is still needed. Position on a common scale is the easiest encoding to compare. */
export function ResultBullet({ min, exp, need, scale }: { min: bigint; exp: bigint; need: bigint | null; scale: bigint }) {
  const p = (v: bigint) => Math.max(0, Math.min(100, rawToDecimal(v, 0).div(rawToDecimal(scale > 0n ? scale : 1n, 0)).mul(100).toNumber()));
  const covers = need !== null && min >= need;
  return (
    <div className="bullet" role="img" aria-label={`You would get at least ${usd(min, 'floor')} and about ${usd(exp)} USDC (estimate)${need !== null ? `; ${usd(need, 'ceil')} needed — ${covers ? 'covered' : 'not covered'}` : ''}.`}>
      <div className="bullet-track">
        <div className={`bullet-min ${covers ? 'ok' : 'short'}`} style={{ width: `${p(min)}%` }} />
        <div className="bullet-est" style={{ left: `${p(min)}%`, width: `${Math.max(0.8, p(exp) - p(min))}%` }} />
        {need !== null && <div className="bullet-need" style={{ left: `${p(need)}%` }} />}
      </div>
      <div className="bullet-label" aria-hidden="true"><span><b>{usd(min, 'floor')}</b>–{usd(exp)} USDC <em>estimate</em></span>{need !== null && <span>┃ needed {usd(need, 'ceil')}</span>}</div>
    </div>
  );
}
