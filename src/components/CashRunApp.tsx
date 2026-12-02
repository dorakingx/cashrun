'use client';
// CashRun v3.2 — one answer surface, one goal number, one refresh control per area.
// Patterns: goal bar (Monzo), "You sell → You get" with minimum + estimate (Wise/Uniswap), rules behind a gear
// (Uniswap/Phantom), status = icon + 1–2 words (Stripe/GitHub), details in a sheet (Apple HIG).
// Read-only: no wallet connection, no signing, no swap.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Decimal from 'decimal.js';
import { ArrowDown, ArrowUpToLine, Check, ChevronDown, ChevronUp, FlaskConical, Home, Info, Lock, MousePointerClick, RotateCw, Scale, ShieldCheck, SlidersHorizontal, Flag, Clock3, PieChart, Waves, X as XIcon } from 'lucide-react';
import { formatRaw, rawToDecimal } from '@/domain/amounts';
import { USDC_DECIMALS, USDC_MINT, solscanToken } from '@/domain/assets';
import { FAILURE_TEXT } from '@/domain/errors';
import { assessOne, evaluate, qKey, type AmountRow, type AssetRow } from '@/domain/evaluate';
import { FRESH_LIMIT_S, freshness } from '@/domain/freshness';
import { DEFAULT_RULE, DEFAULT_SETTINGS, parseSettings, planComparison, type RuleInput, type Settings } from '@/domain/plan';
import { refreshCheck } from '@/domain/refresh';
import type { AssetHolding, BalanceSnapshot, Mode, Phase, QuoteResult, ReferencePrice, RunMeta } from '@/domain/types';
import { approx, Badge, FreshRing, ShareBar, GoalBar, HeroArt, NoMatchArt, ProceedsBar, STATUS, StatusIcon, TokenCoin, UsdcCoin, usd, type Marker, type Status } from './visuals';

const MODE_LABEL: Record<Mode, string> = { live: 'Live', sample: 'Recorded', 'sample-missing-price': 'Recorded' };
const MODE_LONG: Record<Mode, string> = {
  live: 'Live data from Solana RPC, CoinGecko and Jupiter.',
  sample: 'Recorded snapshot: a made-up wallet with real CoinGecko prices and Jupiter quotes recorded on 2 Dec 2026.',
  'sample-missing-price': 'Recorded snapshot with JUP’s price removed on purpose to show the “can’t tell” state.',
};

function rowStatus(r: AmountRow): Status {
  if (!r.result) return 'pending';
  if (!r.result.ok) return 'failed';
  const a = r.assessment!;
  if (a.overall === 'meets-quote-conditions') return 'ok';
  if (a.overall === 'needs-refresh') return 'stale';
  if (a.overall === 'insufficient-data') return 'unknown';
  if (a.holding.status === 'fail') return 'rules';
  if (a.target.status === 'fail') return 'short';
  return 'price';
}
/** near miss: confirmed too small, but within 1 % of what is needed (shown amber, still not a pass) */
function nearMiss(a: AssetRow, R: bigint | null): boolean {
  if (R === null || R <= 0n) return false;
  const best = a.rows.reduce<bigint | null>((m, r) => (r.Leff != null && (m === null || r.Leff > m) ? r.Leff : m), null);
  return best !== null && best < R && (R - best) * 100n <= R;
}
function assetStatus(a: AssetRow): Status {
  switch (a.display) {
    case 'meets-quote-conditions': return 'ok';
    case 'needs-refresh': return 'stale';
    case 'insufficient-data': return a.rows.some((r) => r.assessment) ? 'unknown' : 'failed';
    case 'does-not-meet': { const s = a.rows.map(rowStatus); return s.includes('price') ? 'price' : s.includes('short') ? 'short' : 'rules'; }
    case 'excluded': return 'kept';
    case 'not-compared': return 'notcompared';
    case 'no-amount': return 'nothing';
    case 'input-error': return 'fix';
    default: return 'pending';
  }
}

type Sel = { mint: string; amount: string } | null;
type Before = { at: string; s: Status; invalid: boolean; was?: string; pctBefore?: number; cap?: string };

async function post<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T & { serverTime?: string }> {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(j?.error?.message ?? `HTTP ${r.status}`), { field: j?.error?.field });
  return j as T & { serverTime?: string };
}
const exact = (raw: bigint | string, d: number) => formatRaw(BigInt(raw), d);
const time = (iso: string | null | undefined) => (iso ? `${new Date(iso).toISOString().slice(11, 19)} UTC` : 'not stated');
const gapPct = (g: Decimal | null | undefined) => (g ? `${g.mul(100).toDecimalPlaces(2, Decimal.ROUND_UP).toFixed(2)}%` : '?');
const pctOf = (q: bigint, B: bigint) => (B > 0n ? Math.round(Number((q * 10000n) / B) / 100) : 0);
/** whole USDC when the value is whole, cents otherwise; rounding direction chosen by the caller */
const usdS = (raw: bigint, mode: 'floor' | 'ceil' | 'round' = 'round') => (raw % 1_000_000n === 0n ? usd(raw, mode, 0) : usd(raw, mode, 2));

export default function CashRunApp() {
  const [mode, setMode] = useState<Mode>('sample');
  const [address, setAddress] = useState('');
  const [addressError, setAddressError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('initial');
  const [snap, setSnap] = useState<BalanceSnapshot | null>(null);
  const [prices, setPrices] = useState<Map<string, ReferencePrice>>(new Map());
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [share, setShare] = useState(DEFAULT_RULE.maxSharePct);
  const [quotes, setQuotes] = useState<Map<string, QuoteResult>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sel, setSel] = useState<Sel>(null);
  const [before, setBefore] = useState<Before | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [tick, setTick] = useState(() => Date.now());
  const [announce, setAnnounce] = useState('');
  const [demo, setDemo] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [draft, setDraft] = useState<{ settings: Settings; share: string } | null>(null);
  const runRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const rulesRef = useRef<HTMLDialogElement>(null);

  useEffect(() => { setDemo(new URLSearchParams(window.location.search).has('demo')); const t = setInterval(() => setTick(Date.now()), 1000); return () => clearInterval(t); }, []);

  const nowMs = useMemo(() => {
    if (mode === 'live') return tick + serverOffsetMs;
    const times: number[] = [];
    if (snap) times.push(Date.parse(snap.fetchedAt));
    for (const p of prices.values()) times.push(Date.parse(p.fetchedAt));
    for (const q of quotes.values()) if (q.ok) times.push(Date.parse(q.quote.fetchedAt));
    return (times.length ? Math.max(...times) : tick) + clockOffsetMs;
  }, [mode, tick, serverOffsetMs, snap, prices, quotes, clockOffsetMs]);

  const parsed = useMemo(() => (snap ? parseSettings(settings, snap.holdings) : null), [settings, snap]);
  const plan = useMemo(() => (snap && parsed ? planComparison(snap, prices, parsed) : null), [snap, prices, parsed]);
  const ctx = useMemo(() => (snap && parsed && plan && parsed.G ? { snap, prices, parsed, plan, quotes, slippageBps: settings.slippageBps, nowMs, usdcMint: USDC_MINT } : null), [snap, parsed, plan, prices, quotes, settings.slippageBps, nowMs]);
  const rows = useMemo(() => (ctx ? evaluate(ctx) : []), [ctx]);
  // verdicts as they were when the quotes were taken — shown faded when quotes are old (never as current)
  const quoteTime = useMemo(() => { const t = [...quotes.values()].flatMap((q) => (q.ok ? [Date.parse(q.quote.fetchedAt)] : [])); return t.length ? Math.max(...t) : null; }, [quotes]);
  const rowsThen = useMemo(() => (ctx && quoteTime ? evaluate({ ...ctx, nowMs: quoteTime }) : []), [ctx, quoteTime]);

  const cancelRun = () => { abortRef.current?.abort(); abortRef.current = null; runRef.current++; };
  const noteServer = (m: Mode, st?: string) => { if (st && m === 'live') { const t = Date.parse(st); if (Number.isFinite(t)) setServerOffsetMs(t - Date.now()); } };

  const readSnapshot = useCallback(async (m: Mode, addr: string, ph: Phase, signal: AbortSignal, onlyMints?: string[]) => {
    const h = await post<{ snapshot: BalanceSnapshot; meta: RunMeta }>('/api/holdings', { mode: m, phase: ph, address: m === 'live' ? addr : '' }, signal);
    const mints = onlyMints ?? h.snapshot.holdings.filter((x) => x.candidate && x.mint).map((x) => x.mint!).slice(0, 7);
    const p = await post<{ prices: ReferencePrice[]; meta: RunMeta }>('/api/prices', { mode: m, phase: ph, mints: mints.length ? mints : [USDC_MINT] }, signal);
    return { h, p };
  }, []);

  /** Read (or re-read) balances and prices, then quote every planned amount. One user action. */
  const run = useCallback(async (m: Mode, addr: string, s: Settings, ph: Phase, keepQuotes: Map<string, QuoteResult>, keepBefore = false) => {
    cancelRun();
    const ac = new AbortController(); abortRef.current = ac; const id = runRef.current;
    setLoadError(null); if (!keepBefore) setBefore(null);
    setBusy('Reading balances and prices');
    try {
      const { h, p } = await readSnapshot(m, addr, ph, ac.signal);
      if (id !== runRef.current) return;
      noteServer(m, p.serverTime);
      const pm = new Map(p.prices.map((x) => [x.mint, x]));
      setSnap(h.snapshot); setPrices(pm);
      const ps = parseSettings(s, h.snapshot.holdings);
      const pl = planComparison(h.snapshot, pm, ps);
      if (ps.errors.length || pl.status !== 'needs-usdc') { setBusy(null); return; }
      const fresh = (mint: string, q: bigint) => { const r = keepQuotes.get(qKey(mint, q, s.slippageBps)); return m !== 'live' && r?.ok && freshness('quote', Date.parse(r.quote.fetchedAt), Date.parse(h.snapshot.fetchedAt)) !== 'stale'; };
      const targets = pl.assets.filter((a) => a.state === 'quote').map((a) => ({ mint: a.mint, amounts: a.amounts.filter((q) => !fresh(a.mint, q)) })).filter((t) => t.amounts.length);
      const total = targets.reduce((n, t) => n + t.amounts.length, 0);
      let done = 0; let tokensDone = 0;
      setQuotes(() => { const n = new Map(keepQuotes); targets.forEach((t) => t.amounts.forEach((a) => n.delete(qKey(t.mint, a, s.slippageBps)))); return n; });
      setBusy(total ? `Checking tokens 0/${targets.length}` : null);
      for (const t of targets) {
        try {
          const r = await post<{ results: QuoteResult[]; meta: RunMeta }>('/api/quote', { mode: m, phase: ph, runId: `r${id}`, inputMint: t.mint, amounts: t.amounts.map(String), slippageBps: s.slippageBps }, ac.signal);
          if (id !== runRef.current) return;
          noteServer(m, r.serverTime);
          setQuotes((prev) => { const n = new Map(prev); r.results.forEach((x) => n.set(qKey(t.mint, x.amount, s.slippageBps), x)); return n; });
        } catch (e) {
          if ((e as Error).name === 'AbortError' || id !== runRef.current) return;
          const at = new Date().toISOString();
          setQuotes((prev) => { const n = new Map(prev); t.amounts.forEach((a) => n.set(qKey(t.mint, a, s.slippageBps), { ok: false, amount: a.toString(), code: 'network', message: (e as Error).message, retryable: true, at })); return n; });
        }
        done += t.amounts.length; tokensDone += 1;
        setBusy(`Checking tokens ${tokensDone}/${targets.length}`);
      }
      if (id === runRef.current) { setBusy(null); setAnnounce(`Checked ${done} amounts.`); }
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      const err = e as Error & { field?: string };
      if (err.field === 'address') setAddressError(err.message); else setLoadError(err.message);
      setBusy(null);
    }
  }, [readSnapshot]);

  const start = (m: Mode) => {
    setAddressError(null);
    if (m === 'live' && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address.trim())) { setAddressError('Enter a Solana address: 32–44 base58 characters (no 0, O, I or l).'); return; }
    if (parseSettings({ ...settings, rules: {} }, []).errors.some((e) => e.field === 'target')) return;
    setMode(m); setPhase('initial'); setQuotes(new Map()); setSel(null); setBefore(null); setClockOffsetMs(0);
    void run(m, address.trim(), settings, 'initial', new Map());
  };
  const recheck = (s = settings) => { if (snap) { setClockOffsetMs(0); setBefore(null); void run(mode, snap.owner, s, phase, quotes); } };
  const startOver = () => { cancelRun(); setSnap(null); setQuotes(new Map()); setSel(null); setBefore(null); setBusy(null); setSheet(false); setSettings(DEFAULT_SETTINGS); setShare(DEFAULT_RULE.maxSharePct); };

  // the working option that sells the smallest share of a holding is pre-selected (explicit axis, never "best")
  const answers = useMemo(() => rows.flatMap((a) => a.rows.filter((r) => r.assessment?.overall === 'meets-quote-conditions').map((r) => ({ a, r, share: a.B > 0n ? Number((r.amount * 10000n) / a.B) : 0 }))).sort((x, y) => x.share - y.share), [rows]);
  const first = answers[0];
  const firstUnknown = useMemo(() => { const a = rows.find((x) => x.display === 'insufficient-data' && x.rows.some((r) => r.assessment)); const r = a?.rows.filter((x) => x.assessment?.overall === 'insufficient-data').sort((p, q) => (p.amount < q.amount ? -1 : 1))[0]; return a && r ? { a, r } : null; }, [rows]);
  useEffect(() => { const f = first ?? firstUnknown; if (!busy && !sel && f) setSel({ mint: f.a.mint, amount: f.r.amount.toString() }); }, [busy, sel, first, firstUnknown]);

  const selAsset = sel && plan ? plan.assets.find((a) => a.mint === sel.mint) ?? null : null;
  const selRow = useMemo(() => (ctx && selAsset && sel ? rows.find((r) => r.mint === sel.mint)?.rows.find((x) => x.amount.toString() === sel.amount) ?? assessOne(ctx, selAsset, BigInt(sel.amount)) : null), [ctx, selAsset, sel, rows]);
  const pick = (mint: string, amount: bigint) => { setSel({ mint, amount: amount.toString() }); setBefore(null); if (window.matchMedia('(max-width: 900px)').matches) setSheet(true); };

  const refresh = async () => {
    if (!selAsset || !selRow || !snap || !parsed || parsed.targetRaw === null || !plan) return;
    const s0 = rowStatus(selRow);
    const nextPhase: Phase = mode === 'live' ? 'initial' : 'refresh';
    cancelRun();
    const ac = new AbortController(); abortRef.current = ac; const id = runRef.current;
    setBusy('Refreshing');
    try {
      const { h, p } = await readSnapshot(mode, snap.owner, nextPhase, ac.signal, [selAsset.mint]);
      if (id !== runRef.current) return;
      noteServer(mode, p.serverTime);
      const pm = new Map(prices); p.prices.forEach((x) => pm.set(x.mint, x));
      const hold = h.snapshot.holdings.find((x) => x.mint === selAsset.mint);
      const rule = parseSettings(settings, h.snapshot.holdings).rules.get(selAsset.mint);
      const out = hold && rule ? refreshCheck({ targetRaw: parsed.targetRaw, usdcRaw: h.snapshot.usdcRaw === null ? null : BigInt(h.snapshot.usdcRaw), B: BigInt(hold.raw), rule, q: selRow.amount }) : { R: null, qMax: null, state: 'input-error' as const, reason: 'gone' };
      const kept = new Map(quotes);
      if (out.state === 'requote') {
        const q = await post<{ results: QuoteResult[]; meta: RunMeta }>('/api/quote', { mode, phase: nextPhase, runId: `f${id}`, inputMint: selAsset.mint, amounts: [selRow.amount.toString()], slippageBps: settings.slippageBps }, ac.signal);
        if (id !== runRef.current) return;
        kept.set(qKey(selAsset.mint, selRow.amount, settings.slippageBps), q.results[0]!);
        setQuotes(new Map(kept));
      }
      setPhase(nextPhase); setClockOffsetMs(0);
      setBefore({ s: s0, at: new Date().toISOString(), invalid: out.state === 'invalidated', was: `${approx(selRow.amount, selAsset.decimals)} ${selAsset.symbol}`, pctBefore: pctOf(selRow.amount, selAsset.B), cap: share });
      setAnnounce(out.state === 'invalidated' ? 'Refreshed: this amount is now over your limit.' : 'Refreshed.');
      void run(mode, snap.owner, settings, nextPhase, kept, true); // re-check the list against the new balances
    } catch (e) { if ((e as Error).name !== 'AbortError') setLoadError((e as Error).message); setBusy(null); }
  };

  const openRules = () => { setSheet(false); setDraft({ settings, share }); rulesRef.current?.showModal(); };
  const applyRules = () => { if (!draft) return; rulesRef.current?.close(); setSettings(draft.settings); setShare(draft.share); setSel(null); recheck(draft.settings); setDraft(null); };
  const ds = draft?.settings ?? settings; const dshare = draft?.share ?? share;
  const setD = (fn: (s: Settings) => Settings) => setDraft((d) => (d ? { ...d, settings: fn(d.settings) } : d));
  const setDRule = (mint: string, patch: Partial<RuleInput>) => setD((s) => ({ ...s, rules: { ...s.rules, [mint]: { ...(s.rules[mint] ?? DEFAULT_RULE), ...patch } } }));
  const setDShare = (pct: string) => setDraft((d) => { if (!d) return d; const rules = { ...d.settings.rules }; for (const h of snap?.holdings.filter((x) => x.candidate) ?? []) rules[h.mint!] = { ...(rules[h.mint!] ?? DEFAULT_RULE), maxSharePct: pct }; return { settings: { ...d.settings, rules }, share: pct }; });
  const draftErrs = draft && snap ? parseSettings(draft.settings, snap.holdings).errors : [];

  const C = snap?.usdcRaw == null ? null : BigInt(snap.usdcRaw);
  const T = parsed?.targetRaw ?? null;
  const R = plan?.R ?? null;
  const scale = R !== null && R > 0n ? (R * 14n) / 10n : 1n; // fixed per need: the needed line sits at 71.4 %
  const rank = (st: Status) => (st === 'ok' ? 0 : st === 'unknown' || st === 'stale' ? 1 : st === 'kept' || st === 'notcompared' || st === 'nothing' ? 3 : 2);
  const list = [...rows].sort((x, y) => rank(assetStatus(x)) - rank(assetStatus(y)));
  const anyStale = rows.some((a) => assetStatus(a) === 'stale');
  const selS = selRow ? rowStatus(selRow) : null;
  const selQ = selRow?.result?.ok ? selRow.result.quote : null;
  const goalAdd = selRow && selQ && selRow.Leff != null && selRow.assessment?.holding.status === 'pass' ? { min: selRow.Leff, exp: BigInt(selQ.outRaw) } : null;
  // what "Fit to max" would give: the largest checked amount for this token under the current rules
  const fitPreview = useMemo(() => { if (!selAsset) return null; const r = rows.find((x) => x.mint === selAsset.mint); const best = r?.rows.filter((x) => x.Leff != null && x.assessment?.holding.status === 'pass').sort((p, q) => (p.amount < q.amount ? 1 : -1))[0]; return best ? { amount: best.amount, Leff: best.Leff!, decimals: r!.decimals, symbol: r!.symbol } : null; }, [rows, selAsset]);
  // the goal bar mirrors the overall verdict of the selected sale: green only for a confirmed pass
  const goalTone = selS === 'stale' ? 'stale' : selS === 'overmax' ? 'warn' : selS === 'ok' ? 'ok' : selS === 'unknown' || selS === 'failed' ? 'unknown' : selRow?.assessment?.target.status === 'fail' ? 'bad' : 'unknown';
  const candidates = snap?.holdings.filter((h) => h.candidate) ?? [];
  const notUsed = snap?.holdings.filter((h) => !h.candidate && h.mint !== USDC_MINT) ?? [];
  const errs = parsed?.errors ?? [];
  const nWays = new Set(answers.map((x) => x.a.mint)).size;
  const Rtxt = R !== null ? usdS(R, 'ceil') : '';
  const firstSym = first?.a.symbol ?? '';
  const couldCover = rows.filter((a) => assetStatus(a) === 'unknown' && R !== null && a.rows.some((r) => r.Leff != null && r.Leff >= R));
  const heading = 'Your tokens';
  void firstSym;
  const noneWork = !busy && !anyStale && nWays === 0 && couldCover.length === 0 && rows.length > 0 && plan?.status === 'needs-usdc';
  const rulesBlock = rows.some((a) => ['short', 'price', 'rules', 'nothing'].includes(assetStatus(a)));
  const unknownRows = rows.filter((a) => assetStatus(a) === 'unknown');
  const customRules = share !== DEFAULT_RULE.maxSharePct || settings.gapPct !== DEFAULT_SETTINGS.gapPct || settings.slippageBps !== DEFAULT_SETTINGS.slippageBps || Object.values(settings.rules).some((r) => r.keep || r.minKeep !== '0' || r.maxAmount !== '');

  const repOf = (a: AssetRow) => { const ok = a.rows.filter((r) => rowStatus(r) === 'ok').sort((x, y) => (x.amount < y.amount ? -1 : 1))[0]; return (ok ?? [...a.rows].reverse().find((r) => r.Leff != null))?.amount.toString(); };
  const markersFor = (a: AssetRow): Marker[] => {
    const extra = sel?.mint === a.mint && selRow && !a.rows.some((r) => r.amount.toString() === sel.amount) ? [selRow] : [];
    const muted = assetStatus(a) === 'unknown';
    return [...a.rows, ...extra].map((r) => ({
    key: r.amount.toString(), at: r.Leff ?? null, exp: r.result?.ok ? BigInt(r.result.quote.outRaw) : null, s: extra.includes(r) && r.assessment?.holding.status === 'fail' ? 'overmax' as Status : rowStatus(r) === 'short' && R !== null && r.Leff != null && (R - r.Leff) * 100n <= R ? 'almost' as Status : rowStatus(r), selected: sel?.mint === a.mint && sel.amount === r.amount.toString(),
    rep: sel?.mint === a.mint ? false : repOf(a) === r.amount.toString(),
    caption: r.Leff != null ? `≥${usd(r.Leff, 'floor', 0)}` : undefined,
    muted: muted && ['short', 'price', 'rules'].includes(rowStatus(r)),
    label: `Select selling ${exact(r.amount, a.decimals)} ${a.symbol}: ${STATUS[rowStatus(r)].word}${r.Leff != null ? `, at least ${usd(r.Leff, 'floor')} USDC` : ''}${extra.includes(r) ? ' (your earlier pick)' : ''}`,
  }));
  };
  const subFor = (a: AssetRow, s: Status): string => {
    const selHere = sel?.mint === a.mint ? a.rows.find((r) => r.amount.toString() === sel.amount) : undefined;
    const best = a.rows.filter((r) => rowStatus(r) === 'ok').sort((x, y) => (x.amount < y.amount ? -1 : 1))[0];
    const show = selHere ?? best;
    if (s === 'ok' && show) return selHere ? '' : `${approx(show.amount, a.decimals)} ${a.symbol}`;
    if (s === 'overmax') return `${pctOf(BigInt(sel!.amount), a.B)}% · max ${share}%`;
    if (s === 'short' || s === 'almost') { const m = [...a.rows].reverse().find((r) => r.Leff != null); return m && R !== null ? `up to ${usd(R - m.Leff!, 'ceil', 0)} short` : ''; }
    if (s === 'price') return `gap over ${settings.gapPct}%`;
    if (s === 'unknown') return a.rows.some((r) => r.assessment?.price.status === 'unknown') ? 'no CoinGecko price' : 'data incomplete';
    if (s === 'failed') { const f = a.rows.find((r) => r.result && !r.result.ok)?.result; return f && !f.ok && f.code === 'no-route' ? 'no route' : ''; }
    if (s === 'notcompared') return 'limit 3 per run';
    return '';
  };

  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      <header className="top">
        <div className="wrap">
          <div className="brand"><Flag size={22} strokeWidth={2.5} aria-hidden="true" />CashRun</div>
          {snap && (
            <div className="row nowrap">
              <span className={`mode ${mode === 'live' ? 'live' : 'rec'}`} data-testid="mode-label" title={MODE_LONG[mode]}>{mode === 'live' ? '● ' : ''}{MODE_LABEL[mode]}{mode !== 'live' && <span className="hide-xs"> snapshot</span>}<span className="sr">. {MODE_LONG[mode]}</span></span>
              {demo && mode !== 'live' && <button className="chipbtn" onClick={() => setClockOffsetMs((o) => o + 60_000)} aria-label="Demo: let 60 seconds pass" title="Demo: let 60 seconds pass"><FlaskConical size={15} aria-hidden="true" /><span>+60 s</span></button>}
              <button className="chipbtn" aria-label="New check" title="New check" onClick={startOver}><Home size={15} aria-hidden="true" /><span className="hide-sm">New check</span></button>
            </div>
          )}
        </div>
      </header>
      <main id="main" className="wrap">
        <p className="sr" aria-live="polite">{announce}</p>
        {!snap ? (
          <section className="start" aria-labelledby="start-h">
            <HeroArt />
            <h1 id="start-h">How much USDC do you need?</h1>
            <form className="card startform" onSubmit={(e) => { e.preventDefault(); start('live'); }}>
              <label htmlFor="target">Target</label>
              <div className="amount-in"><input id="target" type="text" inputMode="decimal" value={settings.target} onChange={(e) => setSettings((s) => ({ ...s, target: e.target.value }))} aria-invalid={errs.some((x) => x.field === 'target')} /><span>USDC</span></div>
              <label htmlFor="addr">Solana address</label>
              <input id="addr" type="text" autoComplete="off" spellCheck={false} value={address} maxLength={64} placeholder="Paste a public address" onChange={(e) => setAddress(e.target.value)} aria-invalid={!!addressError} aria-describedby={addressError ? 'addr-err' : undefined} />
              {addressError && <div id="addr-err" className="field-error">{addressError}</div>}
              <button className="primary wide" type="submit" disabled={!!busy}>Check</button>
              <div className="ro"><Lock size={14} aria-hidden="true" /> Read-only</div>
            </form>
            <div className="row center">
              <button className="link" onClick={() => start('sample')} disabled={!!busy}>Try the sample</button>
              {demo && <button className="link" onClick={() => start('sample-missing-price')} disabled={!!busy}>Sample · no price</button>}
            </div>
            {busy && <p role="status" className="center hint">{busy}…</p>}
            {loadError && <div className="error" role="alert">Could not load: {loadError}</div>}
          </section>
        ) : (
          <div className="layout">
            <div className="col">
              <section className="card goal" aria-labelledby="goal-h">
                <h1 id="goal-h" className="sr">How much USDC do you need?</h1>
                <div className="goal-head">
                  {C !== null && T !== null && <GoalBar have={C} target={T} add={goalTone === 'stale' || goalTone === 'warn' ? null : goalAdd} ghost={selRow?.Leff ?? null} tone={goalTone} addLabel={selAsset && goalTone === 'stale' ? `${selAsset.symbol}: quote old` : selAsset && goalTone === 'warn' ? `${selAsset.symbol}: over your max` : goalAdd && selAsset ? (goalTone === 'unknown' ? `${selAsset.symbol}: can’t tell` : goalTone === 'ok' ? `${selAsset.symbol} covers it` : `${selAsset.symbol} falls short`) : undefined} />}
                  <div className="big" data-testid="still-needed">{plan?.status === 'usdc-unknown' ? 'USDC unknown' : R === 0n ? 'Target reached' : R != null ? <>{Rtxt}<small> USDC to go</small></> : '—'}</div>
                  <span className="sr" data-testid="available">{C === null ? 'unknown' : usdS(C, 'floor')}</span>
                </div>
              </section>

              <section className="section" aria-labelledby="ans-h">
                <div className="section-head">
                  <h2 id="ans-h">{heading}{busy && <span className="pill-state" role="status">{busy.replace('Checking tokens ', '').replace(/^(\d+\/\d+)$/, '$1 tokens').replace('Reading balances and prices', 'reading balances')}</span>}{anyStale && !busy && <span className="pill-state stale"><Clock3 size={14} aria-hidden="true" />Old quotes</span>}</h2>
                  <div className="row nowrap">
                    {anyStale && !busy && !selRow && <button className="primary" onClick={() => recheck()}><RotateCw size={16} aria-hidden="true" /> Refresh all</button>}
                    <button className="chipbtn rules-chip" onClick={openRules} aria-label={`Rules: sell at most ${share}% of each token, price gap at most ${settings.gapPct}%, slippage ${(settings.slippageBps / 100).toFixed(1)}%`} title={`Max sell ${share}% · max gap ${settings.gapPct}% · slippage ${(settings.slippageBps / 100).toFixed(1)}%`}>
                      <SlidersHorizontal size={16} aria-hidden="true" /><span>Rules</span>{customRules && <span className="rules-changed">custom</span>}
                    </button>
                  </div>
                </div>
                {!busy && errs.length > 0 && <div className="error" role="alert">{errs[0]!.message} <button className="link" onClick={openRules}>Fix</button></div>}
                {!busy && plan?.status === 'target-held' && <div className="empty"><Badge s="ok" big /> You already hold the target.</div>}
                {list.length > 0 && <div className="attrib top">Prices by <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">CoinGecko</a> · quotes by Jupiter</div>}
                {list.length > 0 && R !== null && R > 0n && <div className="lane" aria-hidden="true"><span /><span /><div className="lane-bar"><span className="lane-need" style={{ left: `${100 / 1.4}%` }}>needed {usd(R, 'ceil', 0)}</span></div></div>}
                <ul className="tokens">
                  {list.map((a) => {
                    const base = busy && a.rows.some((r) => !r.result) ? 'pending' : assetStatus(a);
                    const pickOver = sel?.mint === a.mint && before?.invalid;
                    const now: Status = pickOver ? 'overmax' : base === 'short' && nearMiss(a, R) ? 'almost' : base;
                    const then = rowsThen.find((x) => x.mint === a.mint);
                    const was: Status | null = now === 'stale' && then ? assetStatus(then) : null;
                    const shown: Status = now;
                    const showRow = was && then ? then : a;
                    const sub = was ? `last: ${STATUS[was].word}` : subFor(showRow, shown);
                    return (
                    <li key={a.mint} className={`token ${STATUS[shown].tone}${now === 'stale' ? ' old' : ''}${sel?.mint === a.mint ? ' sel' : ''}`} data-testid={`asset-${a.symbol}`}>
                      <span className="tk-coin"><TokenCoin mint={a.mint} symbol={a.symbol} size={32} /></span>
                      <span className="tk-name"><b>{a.symbol}</b><span className={`tk-status ${STATUS[shown].tone}`} title={STATUS[shown].long}><StatusIcon s={shown} size={13} />{STATUS[shown].word}{sub ? <span className="tk-sub"> · {sub}</span> : null}<span className="sr">. {now === 'stale' ? `Old quote; this was the result at ${time(new Date(quoteTime ?? 0).toISOString())}. ` : ''}{STATUS[shown].long}</span></span></span>
                      <div className="tk-bar">{now === 'pending' ? <div className="pbar loading" aria-hidden="true"><div className="pbar-track"><div className="pbar-need" style={{ left: `${100 / 1.4}%` }} /></div></div> : showRow.rows.some((r) => r.result) ? <ProceedsBar markers={was ? markersFor(showRow).map((m) => ({ ...m, s: 'stale' as Status, label: `${m.label} (old quote)` })) : markersFor(showRow)} need={R} scale={scale} onPick={(k) => pick(a.mint, BigInt(k))} dim={now === 'stale'} /> : null}</div>
                    </li>
                  ); })}
                </ul>
              </section>
            </div>

            <aside className={`detail card${sheet ? ' open' : ''}${selRow || noneWork ? '' : ' none'}`} aria-labelledby="det-h">
              {!selRow && noneWork && rulesBlock && <div className="peek nw"><span className="tk-status bad"><StatusIcon s="short" size={14} />No token covers it</span><button className="primary" onClick={openRules}><SlidersHorizontal size={16} aria-hidden="true" /> Loosen rules</button></div>}
              {selRow && selAsset && selS && (
                <div className={`peek${selS === 'stale' ? ' old' : ''}`}>
                  <button className="peek-main" onClick={() => setSheet(true)} aria-label={`Open the selected sale: ${STATUS[selS].word}`}>
                    <TokenCoin mint={selAsset.mint} symbol={selAsset.symbol} size={28} /><span className="peek-amt">{selS === 'stale' ? 'last: ' : ''}{approx(selRow.amount, selAsset.decimals)} {selAsset.symbol} → <b>≥{selRow.Leff != null ? usd(selRow.Leff, 'floor', 0) : '—'}</b></span><Badge s={selS} /><ChevronUp size={18} aria-hidden="true" />
                  </button>
                </div>
              )}
              <div className="det-top"><div className="sheet-grab" aria-hidden="true" /><h2 id="det-h" className="sr">{selAsset ? `Selected sale: ${selAsset.symbol}` : 'Details'}</h2><button className="iconbtn sm sheet-close" onClick={() => setSheet(false)} aria-label="Close"><XIcon size={18} aria-hidden="true" /></button></div>
              {selRow && selAsset ? (
                <Detail a={selAsset} row={selRow} s={selS!} R={R} G={parsed?.G ?? null} prices={prices} snap={snap} nowMs={nowMs} busy={!!busy} before={before} onRefresh={() => (anyStale ? recheck() : void refresh())} onFit={() => { setBefore(null); setSel(fitPreview ? { mint: selAsset.mint, amount: fitPreview.amount.toString() } : null); }} fitText={fitPreview ? `${approx(fitPreview.amount, fitPreview.decimals)} ${fitPreview.symbol} → ≥${usd(fitPreview.Leff, 'floor', 0)}${R !== null && fitPreview.Leff < R ? ` · up to ${usd(R - fitPreview.Leff, 'ceil', 0)} short` : ''}` : null} fitShort={!!fitPreview && R !== null && fitPreview.Leff < R} onRules={openRules} cap={settings.rules[selAsset.mint]?.maxSharePct ?? share} mode={mode} notUsed={notUsed} stale={anyStale} />
              ) : busy ? (
                <div className="det-skel" role="status" aria-label="Checking"><div className="sk-line w40" /><div className="sk-box" /><div className="sk-row"><div className="sk-line w30" /><div className="sk-line w30" /></div><p className="hint center">{busy}…</p></div>
              ) : noneWork ? (
                <div className="empty"><NoMatchArt />
                  {unknownRows.map((a) => <p key={a.mint} className="cause"><StatusIcon s="unknown" size={14} /> {a.symbol}: no CoinGecko price</p>)}
                  {rulesBlock && <button onClick={openRules}><SlidersHorizontal size={16} aria-hidden="true" /> Loosen rules</button>}<About snap={snap} mode={mode} notUsed={notUsed} /></div>
              ) : (
                <div className="empty"><MousePointerClick size={28} aria-hidden="true" /><p>Tap a dot to see that sale</p><About snap={snap} mode={mode} notUsed={notUsed} /></div>
              )}
            </aside>
            {sheet && selRow && <button className="scrim" aria-label="Close details" onClick={() => setSheet(false)} />}
          </div>
        )}

        <dialog ref={rulesRef} className="rules" aria-labelledby="rules-h">
          <form method="dialog" onSubmit={(e) => { e.preventDefault(); applyRules(); }}>
            <div className="row between"><h2 id="rules-h"><SlidersHorizontal size={20} aria-hidden="true" /> Rules</h2><button type="button" className="iconbtn sm" onClick={() => { rulesRef.current?.close(); setDraft(null); }} aria-label="Close"><XIcon size={18} aria-hidden="true" /></button></div>
            <fieldset>
              <legend><Flag size={15} aria-hidden="true" /> Target</legend>
              <div className="amount-in"><input aria-label="Target in USDC" type="text" inputMode="decimal" value={ds.target} onChange={(e) => setD((s) => ({ ...s, target: e.target.value }))} /><span>USDC</span></div>
            </fieldset>
            <fieldset>
              <legend><PieChart size={15} aria-hidden="true" /> Max sell <b>{dshare}%</b> of each token{dshare !== share && <span className="changed">changed</span>}</legend>
              <input type="range" min={5} max={100} step={5} value={Number(dshare) || 50} onChange={(e) => setDShare(e.target.value)} aria-label="Max sell, percent of each token" list="share-marks" />
              <datalist id="share-marks"><option value="25" /><option value="50" /><option value="75" /><option value="100" /></datalist>
              <div className="marks" aria-hidden="true"><span>5%</span><span>25%</span><span>50%</span><span>75%</span><span>100%</span></div>
            </fieldset>
            <fieldset>
              <legend><Scale size={15} aria-hidden="true" /> Max price gap <span className="hint">· minimum vs CoinGecko</span>{ds.gapPct !== settings.gapPct && <span className="changed">changed</span>}</legend>
              <div className="seg" role="group" aria-label="Max price gap vs CoinGecko">
                {['0.5', '1', '2', '3', '5'].map((g) => <button type="button" key={g} aria-pressed={ds.gapPct === g} onClick={() => setD((s) => ({ ...s, gapPct: g }))}>{g}%</button>)}
              </div>
            </fieldset>
            <fieldset>
              <legend><Waves size={15} aria-hidden="true" /> Slippage <span className="hint">· allowed below the quote</span>{ds.slippageBps !== settings.slippageBps && <span className="changed">changed</span>}</legend>
              <div className="seg" role="group" aria-label="Slippage">
                {[10, 30, 50, 100].map((b) => <button type="button" key={b} aria-pressed={ds.slippageBps === b} onClick={() => setD((s) => ({ ...s, slippageBps: b }))}>{(b / 100).toFixed(1)}%</button>)}
              </div>
            </fieldset>
            <fieldset>
              <legend><Lock size={15} aria-hidden="true" /> Keep{JSON.stringify(Object.entries(ds.rules).filter(([, r]) => r.keep).map(([m]) => m).sort()) !== JSON.stringify(Object.entries(settings.rules).filter(([, r]) => r.keep).map(([m]) => m).sort()) && <span className="changed">changed</span>}</legend>
              <div className="keeps">
                {candidates.map((h) => { const r = ds.rules[h.mint!] ?? DEFAULT_RULE; return (
                  <label key={h.mint} className={`keep${r.keep ? ' on' : ''}`}><input type="checkbox" checked={r.keep} onChange={(e) => setDRule(h.mint!, { keep: e.target.checked })} /><TokenCoin mint={h.mint!} symbol={h.symbol} size={22} /><span>{h.symbol}</span>{r.keep ? <Check size={14} aria-hidden="true" /> : null}<span className="sr"> — Keep all {h.symbol} (do not sell)</span></label>
                ); })}
              </div>
            </fieldset>
            <details className="more-rules">
              <summary>More per token <ChevronDown size={16} aria-hidden="true" /></summary>
              {candidates.map((h) => { const r = ds.rules[h.mint!] ?? DEFAULT_RULE; const id = h.mint!.slice(0, 6); return (
                <div key={h.mint} className="more-row">
                  <span className="row nowrap"><TokenCoin mint={h.mint!} symbol={h.symbol} size={20} />{h.symbol}</span>
                  <label htmlFor={`k-${id}`}>Always keep<input id={`k-${id}`} type="text" inputMode="decimal" value={r.minKeep} onChange={(e) => setDRule(h.mint!, { minKeep: e.target.value })} /></label>
                  <label htmlFor={`a-${id}`}>Sell at most<input id={`a-${id}`} type="text" inputMode="decimal" value={r.maxAmount} placeholder="no cap" onChange={(e) => setDRule(h.mint!, { maxAmount: e.target.value })} /></label>
                </div>
              ); })}
            </details>
            {draftErrs.length > 0 && <div className="field-error" role="alert">{draftErrs[0]!.message}</div>}
            <button className="primary wide" type="submit" disabled={draftErrs.length > 0}>Apply</button>
          </form>
        </dialog>
      </main>
      <footer className="foot"><div className="wrap">Not financial advice</div></footer>
    </>
  );
}

function About({ snap, mode, notUsed, bare = false }: { snap: BalanceSnapshot; mode: Mode; notUsed: AssetHolding[]; bare?: boolean }) {
  const items = (
      <ul className="hint">
        <li>{MODE_LONG[mode]}</li><li>{snap.source}</li><li>USDC: {snap.coverage.usdc} · holdings: {snap.coverage.allHoldings}</li>
        {snap.coverage.notes.map((n, i) => <li key={i}>{n}</li>)}
        {notUsed.map((h) => <li key={h.mint ?? 'sol'}><b>{h.symbol}</b> not used — {h.reason}</li>)}
        <li>Up to 3 tokens × 3 amounts are checked per run; options are alternatives, never added together.</li>
        <li>CashRun never signs or sends transactions. Not financial advice.</li>
      </ul>
  );
  if (bare) return items;
  return <details className="numbers"><summary><Info size={15} aria-hidden="true" /> Details</summary>{items}</details>;
}

function Detail({ a, row, s, R, G, prices, snap, nowMs, busy, before, onRefresh, onFit, fitText, fitShort, onRules, cap, mode, notUsed, stale: listStale }: {
  a: { mint: string; symbol: string; decimals: number; B: bigint; qMax: bigint | null }; row: AmountRow; s: Status; R: bigint | null; G: Decimal | null;
  prices: Map<string, ReferencePrice>; snap: BalanceSnapshot; nowMs: number; busy: boolean; before: Before | null; onRefresh: () => void; onFit: () => void; fitText: string | null; fitShort?: boolean; onRules: () => void; cap: string; mode: Mode; notUsed: AssetHolding[]; stale: boolean;
}) {
  const q = row.result?.ok ? row.result.quote : null;
  const as = row.assessment;
  const stale = s === 'stale';
  const pi = prices.get(a.mint); const pu = prices.get(USDC_MINT);
  const age = q ? Math.max(0, Math.round((nowMs - Date.parse(q.fetchedAt)) / 1000)) : null;
  const shortBy = R !== null && row.Leff != null && row.Leff < R ? R - row.Leff : null;
  const rate = q ? rawToDecimal(BigInt(q.outRaw), USDC_DECIMALS).div(rawToDecimal(row.amount, a.decimals)) : null;
  // chips follow the verdict: green only when the whole sale passes
  // each chip shows its own check: pass green, fail red, unknown purple (neutral grey when the quote is old)
  const tone = (st?: string) => (stale ? 'stale' : st === 'fail' ? 'bad' : st === 'pass' ? 'ok' : 'unknown');
  const Rt = R !== null ? usdS(R, 'ceil') : '';
  void Rt;
  const overMax = row.assessment?.holding.status === 'fail' && row.amount > (a.qMax ?? 0n);
  const sv: Status = overMax ? 'overmax' : s;
  const spare = R !== null && row.Leff != null && row.Leff >= R ? row.Leff - R : null;
  const verdict = sv === 'ok' ? 'Covers it' : sv === 'overmax' ? 'Over max' : s === 'short' && shortBy !== null ? `Too small · ${usdS(shortBy, 'ceil')} short` : STATUS[sv].word;
  return (
    <div className="stack" data-testid="trade">
      <div className={`verdict ${STATUS[sv].tone}`} data-testid="verdict"><StatusIcon s={sv} size={22} /><span>{verdict}</span>{sv === 'ok' && spare !== null && <span className="spare">at least {usd(spare, 'floor')} spare</span>}<span className="sr">. {STATUS[sv].long}. Still needed {Rt} USDC.</span></div>
      {before && !overMax && <p className="change" data-testid="refresh-diff">Refreshed · was {STATUS[before.s].word}<span className="sr"> at {time(before.at)}</span></p>}
      {overMax && before && <><p className="change" data-testid="refresh-diff">Balance changed, now {pctOf(row.amount, a.B)}% (max {before.cap}%)<span className="sr">. Was {STATUS[before.s].word} at {time(before.at)}.</span></p><ShareBar before={before.pctBefore ?? 0} after={pctOf(row.amount, a.B)} cap={Number(before.cap ?? 0)} /></>}
      {sv === 'unknown' && as?.price.status === 'unknown' && <p className="cause">No CoinGecko price for {a.symbol}, so the price can’t be checked. Showing the largest size checked.</p>}
      <div className={`swap${stale ? ' dim' : ''}`} role="group" aria-label="Swap">
        <div className="swap-row"><span className="swap-k">You sell</span><span className="swap-v"><TokenCoin mint={a.mint} symbol={a.symbol} /><b>{stale ? 'last: ' : ''}{approx(row.amount, a.decimals)}</b> {a.symbol}<span className="hint">{pctOf(row.amount, a.B)}% of {a.symbol}</span></span></div>
        <div className="swap-mid" aria-hidden="true"><ArrowDown size={18} /></div>
        <div className="swap-row"><span className="swap-k">You get</span><span className="swap-v"><UsdcCoin /><b>{stale ? 'last: ' : ''}{row.Leff != null ? `≥ ${usd(row.Leff, 'floor')}` : '—'}</b> USDC<span className="hint" title="Quote only — not a trade and not advice. Solana network fees are not included.">{q ? 'estimate · network fee (SOL) not included' : row.result && !row.result.ok ? FAILURE_TEXT[row.result.code] ?? row.result.message : 'no quote'}</span></span></div>
      </div>
      {as && (
        <ul className="tri" aria-label="Checks">
          <li className={stale || sv === 'unknown' ? 'idle' : overMax ? 'warn' : tone(as.holding.status)} title={as.holding.reason}>{overMax ? <ArrowUpToLine size={18} aria-hidden="true" /> : <ShieldCheck size={18} aria-hidden="true" />}<span>{stale ? 'was ≤ max' : as.holding.status === 'pass' ? `${pctOf(row.amount, a.B)}% · max ${cap}%` : 'Over max'}</span><span className="sr">: {as.holding.status}. {as.holding.reason}</span></li>
          {!overMax && <li className={stale || sv === 'unknown' ? 'idle' : tone(as.price.status)} title={as.price.reason}><Scale size={18} aria-hidden="true" /><span>{as.gMinimum ? (stale ? `was −${gapPct(as.gMinimum)}` : `−${gapPct(as.gMinimum)} vs CoinGecko`) : 'Price not checked'}</span><span className="sr">: {as.price.status}. Gap on the minimum vs CoinGecko {gapPct(as.gMinimum)}, limit {G ? `${G.mul(100).toFixed(2)}%` : '?'}</span></li>}
        </ul>
      )}
      {overMax && fitText && <p className={`fit-prev${fitShort ? ' warn' : ''}`} data-testid="fit-preview">{fitShort ? <XIcon size={15} aria-hidden="true" /> : <Check size={15} aria-hidden="true" />} At max: {fitText}</p>}
      <div className="row between nowrap">
        {overMax ? <span /> : <span className="fresh" title={q ? `Quote fetched ${time(q.fetchedAt)}` : ''}>{age !== null && <FreshRing age={age} limit={FRESH_LIMIT_S.quote} />}{age !== null && age <= FRESH_LIMIT_S.quote ? `Quote ${age}s` : age !== null ? 'Quote old' : ''}</span>}
        {overMax ? (fitShort ? <button className="primary" onClick={onRules}><SlidersHorizontal size={16} aria-hidden="true" /> Rules</button> : <button className="primary" onClick={onFit} disabled={busy} title={fitText ?? ''}><ArrowUpToLine size={16} aria-hidden="true" /> Fit to max</button>) : listStale ? <button className="primary" onClick={onRefresh} disabled={busy}><RotateCw size={16} aria-hidden="true" /> Refresh all</button> : <button className="primary" onClick={onRefresh} disabled={busy} aria-label="Refresh this quote"><RotateCw size={16} aria-hidden="true" /> Refresh</button>}
      </div>
      <details className="numbers">
        <summary><Info size={15} aria-hidden="true" /> Details</summary>
        <dl className="kv">
          <dt>Mint</dt><dd className="mono">{a.mint} · <a href={solscanToken(a.mint)} target="_blank" rel="noopener noreferrer">Open mint details</a></dd>
          <dt>Rate</dt><dd>{rate ? `1 ${a.symbol} ≈ ${rate.toSignificantDigits(6).toString()} USDC (quote)` : '—'}</dd>
          <dt>Sell (exact)</dt><dd>{exact(row.amount, a.decimals)} {a.symbol}</dd>
          <dt>Still needed</dt><dd>{R === null ? 'unknown' : `${exact(R, USDC_DECIMALS)} USDC`}</dd>
          <dt>Expected (Q)</dt><dd>{q ? `${exact(q.outRaw, USDC_DECIMALS)} USDC` : '—'}</dd>
          <dt>Minimum (L)</dt><dd>{q ? `${exact(q.minOutRaw, USDC_DECIMALS)} USDC quoted` : '—'}{row.slippageApplied && row.Leff != null && q ? `; ${exact(row.Leff, USDC_DECIMALS)} after your ${(q.slippageBpsRequested / 100).toFixed(1)}% slippage (quote returned ${q.slippageBpsReturned} bps)` : ''}</dd>
          <dt>Gap on L / Q</dt><dd>{as ? `${gapPct(as.gMinimum)} / ${gapPct(as.gExpected)} (limit ${G ? `${G.mul(100).toFixed(2)}%` : '?'})` : '—'}</dd>
          <dt>Prices</dt><dd>{a.symbol} {pi?.usd ? `$${pi.usd}` : 'missing'} · USDC {pu?.usd ? `$${pu.usd}` : 'missing'} · CoinGecko as of {time(pi?.sourceAsOf)}</dd>
          <dt>Route</dt><dd>{q ? `${q.router ?? '?'}: ${q.routeLabels.join(' → ') || '—'}` : '—'}</dd>
          <dt>Fee</dt><dd>{q?.fee.feeBps != null ? `${q.fee.feeBps} bps Jupiter fee, already in Q and L (verified on metis routes)` : 'not reported'}</dd>
          <dt>Price impact</dt><dd>{q?.priceImpact ? `${q.priceImpact.value.toFixed(3)} pp` : '—'}</dd>
          <dt>Times</dt><dd>quote {time(q?.fetchedAt)} · balances {time(snap.fetchedAt)}{snap.slot ? ` · slot ${snap.slot}` : ''}{before ? ` · refreshed ${time(before.at)}, was ${STATUS[before.s].word}` : ''}</dd>
        </dl>
        <ul className="hint">{(as?.limits ?? []).map((l) => <li key={l}>{l}</li>)}</ul>
        <About snap={snap} mode={mode} notUsed={notUsed} bare />
      </details>
    </div>
  );
}
