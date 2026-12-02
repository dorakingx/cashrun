'use client';
// CashRun main screen. Picture first, numbers folded. Read-only: no wallet connection, no signing, no swap.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Decimal from 'decimal.js';
import { formatRaw } from '@/domain/amounts';
import { USDC_DECIMALS, USDC_MINT, solscanToken } from '@/domain/assets';
import { FAILURE_TEXT } from '@/domain/errors';
import { assessOne, evaluate, qKey, type AmountRow, type AssetRow, type AssetState } from '@/domain/evaluate';
import { freshness } from '@/domain/freshness';
import { DEFAULT_RULE, DEFAULT_SETTINGS, parseSettings, planComparison, type RuleInput, type Settings } from '@/domain/plan';
import { refreshCheck } from '@/domain/refresh';
import type { BalanceSnapshot, Mode, Phase, QuoteResult, ReferencePrice, RunMeta } from '@/domain/types';
import { approx, Chip, GapGauge, GoalBar, HeroArt, ResultBullet, SellTrack, TokenCoin, TradePicture, usd, type Verdict } from './visuals';

const MODE_LABEL: Record<Mode, string> = {
  live: 'Live data',
  sample: 'Recorded snapshot · synthetic wallet',
  'sample-missing-price': 'Recorded snapshot · injected missing price',
};
const CARD: Record<AssetState, { v: Verdict; label: string }> = {
  'meets-quote-conditions': { v: 'meets', label: 'Quote meets your conditions' },
  'does-not-meet': { v: 'fail', label: 'No match among the checked amounts' },
  'insufficient-data': { v: 'unknown', label: 'Not enough data to assess' },
  'needs-refresh': { v: 'stale', label: 'Needs a fresh quote' },
  pending: { v: 'pending', label: 'Not checked yet' },
  excluded: { v: 'idle', label: 'Excluded by your settings' },
  'not-compared': { v: 'idle', label: 'Not compared in this run' },
  'no-amount': { v: 'idle', label: 'Nothing to sell within your rules' },
  'input-error': { v: 'fail', label: 'Fix this rule' },
};
const ROW: Record<string, { v: Verdict; label: string }> = {
  'meets-quote-conditions': { v: 'meets', label: 'meets your conditions' },
  'does-not-meet': { v: 'fail', label: 'does not meet' },
  'insufficient-data': { v: 'unknown', label: 'not enough data' },
  'needs-refresh': { v: 'stale', label: 'needs a fresh quote' },
};
const rowVerdict = (r: AmountRow) => (r.assessment ? ROW[r.assessment.overall]! : r.result && !r.result.ok ? { v: 'unknown' as Verdict, label: 'quote failed' } : { v: 'pending' as Verdict, label: 'not checked yet' });

type Selected = { mint: string; amount: string } | null;
type Before = { at: string; R: bigint | null; usdcRaw: string | null; B: bigint; qMax: bigint | null; min: bigint | null; label: string; v: Verdict; outcome: string; reason: string | null };

async function post<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T & { serverTime?: string }> {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(j?.error?.message ?? `HTTP ${r.status}`), { field: j?.error?.field });
  return j as T & { serverTime?: string };
}
const exact = (raw: bigint | string, d: number) => formatRaw(BigInt(raw), d);
const time = (iso: string | null | undefined) => (iso ? `${new Date(iso).toISOString().slice(11, 19)} UTC` : 'not stated');
const gapText = (g: Decimal | null | undefined) => (g ? `${g.mul(100).toDecimalPlaces(2, Decimal.ROUND_UP).toFixed(2)}%` : 'unknown');

export default function CashRunApp() {
  const [mode, setMode] = useState<Mode>('sample');
  const [address, setAddress] = useState('');
  const [addressError, setAddressError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('initial');
  const [snap, setSnap] = useState<BalanceSnapshot | null>(null);
  const [prices, setPrices] = useState<Map<string, ReferencePrice>>(new Map());
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [quotes, setQuotes] = useState<Map<string, QuoteResult>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Selected>(null);
  const [before, setBefore] = useState<Before | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [tick, setTick] = useState(() => Date.now());
  const [announce, setAnnounce] = useState('');
  const [editRules, setEditRules] = useState(false);
  const [compared, setCompared] = useState(false);
  const [requestCount, setRequestCount] = useState(0);
  const runRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => { const t = setInterval(() => setTick(Date.now()), 1000); return () => clearInterval(t); }, []);
  const noteServer = (st?: string) => { if (st && mode === 'live') { const t = Date.parse(st); if (Number.isFinite(t)) setServerOffsetMs(t - Date.now()); } };

  // Clock: live = server-aligned wall clock; recorded = paused at the latest recorded read (+ "let time pass").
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
  const errorsByField = useMemo(() => new Map((parsed?.errors ?? []).map((e) => [e.field, e.message])), [parsed]);

  const cancelRun = () => { abortRef.current?.abort(); abortRef.current = null; runRef.current++; };

  const readSnapshot = useCallback(async (m: Mode, addr: string, ph: Phase, signal: AbortSignal, onlyMints?: string[]) => {
    const h = await post<{ snapshot: BalanceSnapshot; meta: RunMeta }>('/api/holdings', { mode: m, phase: ph, address: m === 'live' ? addr : '' }, signal);
    const mints = onlyMints ?? h.snapshot.holdings.filter((x) => x.candidate && x.mint).map((x) => x.mint!).slice(0, 7);
    const p = await post<{ prices: ReferencePrice[]; meta: RunMeta }>('/api/prices', { mode: m, phase: ph, mints: mints.length ? mints : [USDC_MINT] }, signal);
    return { h, p };
  }, []);

  const load = useCallback(async (m: Mode, addr: string) => {
    cancelRun();
    setLoadError(null); setAddressError(null);
    if (m === 'live' && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr.trim())) { setAddressError('Enter a Solana address: 32–44 base58 characters (no 0, O, I or l).'); return; }
    const ac = new AbortController(); abortRef.current = ac; const run = runRef.current;
    setBusy('Reading balances and reference prices…');
    try {
      const { h, p } = await readSnapshot(m, addr.trim(), 'initial', ac.signal);
      if (run !== runRef.current) return;
      if (m === 'live' && p.serverTime) { const t = Date.parse(p.serverTime); if (Number.isFinite(t)) setServerOffsetMs(t - Date.now()); }
      setSnap(h.snapshot); setPrices(new Map(p.prices.map((x) => [x.mint, x])));
      setRequestCount((c) => c + h.meta.requests + p.meta.requests);
      setAnnounce(`Loaded. ${h.snapshot.holdings.filter((x) => x.candidate).length} tokens can be compared.`);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      const err = e as Error & { field?: string };
      if (err.field === 'address') setAddressError(err.message); else setLoadError(err.message);
    } finally { if (run === runRef.current) setBusy(null); }
  }, [readSnapshot]);

  const reset = (m: Mode) => { setMode(m); setPhase('initial'); setQuotes(new Map()); setSelected(null); setBefore(null); setClockOffsetMs(0); setCompared(false); setSettings(DEFAULT_SETTINGS); setEditRules(false); };
  const startSample = (m: Mode) => { reset(m); void load(m, ''); };
  const startLive = () => { reset('live'); void load('live', address); };

  const fetchQuotes = async (targets: { mint: string; amounts: bigint[] }[], ph: Phase, run: number, signal: AbortSignal) => {
    const total = targets.reduce((n, t) => n + t.amounts.length, 0);
    let done = 0;
    setBusy(`Asking Jupiter for quotes: 0 of ${total}`);
    for (const t of targets) {
      try {
        const r = await post<{ results: QuoteResult[]; meta: RunMeta }>('/api/quote', { mode, phase: ph, runId: `r${run}`, inputMint: t.mint, amounts: t.amounts.map(String), slippageBps: settings.slippageBps }, signal);
        if (run !== runRef.current) return;
        noteServer(r.serverTime);
        setQuotes((prev) => { const n = new Map(prev); r.results.forEach((x) => n.set(qKey(t.mint, x.amount, settings.slippageBps), x)); return n; });
        setRequestCount((c) => c + r.meta.requests);
      } catch (e) {
        if ((e as Error).name === 'AbortError' || run !== runRef.current) return;
        const at = new Date().toISOString();
        setQuotes((prev) => { const n = new Map(prev); t.amounts.forEach((a) => n.set(qKey(t.mint, a, settings.slippageBps), { ok: false, amount: a.toString(), code: 'network', message: (e as Error).message, retryable: true, at })); return n; });
      }
      done += t.amounts.length;
      setBusy(`Asking Jupiter for quotes: ${done} of ${total}`);
    }
    if (run === runRef.current) { setBusy(null); setAnnounce(`Done: ${done} amounts checked.`); }
  };

  const compare = async () => {
    if (!plan || !parsed || parsed.errors.length || !snap) return;
    cancelRun();
    const ac = new AbortController(); abortRef.current = ac; const run = runRef.current;
    setCompared(true); setBefore(null);
    let activePlan = plan;
    if (mode === 'live') {
      // re-read balances (and prices) right before quoting, so they are judged together
      setBusy('Re-reading balances and prices…');
      try {
        const { h, p } = await readSnapshot('live', snap.owner, 'initial', ac.signal);
        if (run !== runRef.current) return;
        noteServer(p.serverTime);
        const newPrices = new Map(p.prices.map((x) => [x.mint, x]));
        setSnap(h.snapshot); setPrices(newPrices);
        activePlan = planComparison(h.snapshot, newPrices, parseSettings(settings, h.snapshot.holdings));
      } catch (e) { if ((e as Error).name !== 'AbortError') { setLoadError((e as Error).message); setBusy(null); } return; }
    }
    const isStale = (mint: string, q: bigint) => { const r = quotes.get(qKey(mint, q, settings.slippageBps)); return mode === 'live' || !r || !r.ok || freshness('quote', Date.parse(r.quote.fetchedAt), nowMs) === 'stale'; };
    const targets = activePlan.assets.filter((a) => a.state === 'quote').map((a) => ({ mint: a.mint, amounts: a.amounts.filter((q) => isStale(a.mint, q)) })).filter((t) => t.amounts.length);
    if (!targets.length) { setBusy(null); setAnnounce('All checked amounts already have fresh quotes.'); return; }
    setQuotes((prev) => { const n = new Map(prev); targets.forEach((t) => t.amounts.forEach((a) => n.delete(qKey(t.mint, a, settings.slippageBps)))); return n; });
    await fetchQuotes(targets, phase, run, ac.signal);
  };

  const retryFailed = () => {
    cancelRun();
    const ac = new AbortController(); abortRef.current = ac;
    const targets = rows.filter((r) => r.failed > 0).map((r) => ({ mint: r.mint, amounts: r.rows.filter((x) => x.result && !x.result.ok).map((x) => x.amount) }));
    setQuotes((prev) => { const n = new Map(prev); targets.forEach((t) => t.amounts.forEach((a) => n.delete(qKey(t.mint, a, settings.slippageBps)))); return n; });
    void fetchQuotes(targets, phase, runRef.current, ac.signal);
  };

  const updateSettings = (fn: (s: Settings) => Settings) => { cancelRun(); setBusy(null); setSettings(fn); setBefore(null); };
  const setRule = (mint: string, patch: Partial<RuleInput>) => updateSettings((s) => ({ ...s, rules: { ...s.rules, [mint]: { ...(s.rules[mint] ?? DEFAULT_RULE), ...patch } } }));

  const selAsset = selected && plan ? plan.assets.find((a) => a.mint === selected.mint) ?? null : null;
  const selRow = useMemo(() => (ctx && selAsset && selected ? rows.find((r) => r.mint === selected.mint)?.rows.find((x) => x.amount.toString() === selected.amount) ?? assessOne(ctx, selAsset, BigInt(selected.amount)) : null), [ctx, selAsset, selected, rows]);

  // Refresh this quote: re-read USDC + balances + prices; recompute; re-quote the same amount if it still fits.
  const refreshSelected = async () => {
    if (!selAsset || !selRow || !snap || !parsed || parsed.targetRaw === null || !plan) return;
    const v = selRow.assessment ? ROW[selRow.assessment.overall]! : { v: 'unknown' as Verdict, label: 'not enough data' };
    const snapBefore = { R: plan.R, usdcRaw: snap.usdcRaw, B: selAsset.B, qMax: selAsset.qMax, min: selRow.Leff ?? null, label: v.label, v: v.v };
    const nextPhase: Phase = mode === 'live' ? 'initial' : 'refresh';
    cancelRun();
    const ac = new AbortController(); abortRef.current = ac; const run = runRef.current;
    setBusy('Refreshing balances, price and quote…');
    try {
      const { h, p } = await readSnapshot(mode, snap.owner, nextPhase, ac.signal, [selAsset.mint]);
      if (run !== runRef.current) return;
      noteServer(p.serverTime);
      const newPrices = new Map(prices); p.prices.forEach((x) => newPrices.set(x.mint, x));
      const hold = h.snapshot.holdings.find((x) => x.mint === selAsset.mint);
      const rule = parseSettings(settings, h.snapshot.holdings).rules.get(selAsset.mint);
      const out = hold && rule ? refreshCheck({ targetRaw: parsed.targetRaw, usdcRaw: h.snapshot.usdcRaw === null ? null : BigInt(h.snapshot.usdcRaw), B: BigInt(hold.raw), rule, q: selRow.amount }) : { R: null, qMax: null, state: 'input-error' as const, reason: 'asset no longer held' };
      let failure: string | null = null;
      if (out.state === 'requote') {
        const q = await post<{ results: QuoteResult[]; meta: RunMeta }>('/api/quote', { mode, phase: nextPhase, runId: `f${run}`, inputMint: selAsset.mint, amounts: [selRow.amount.toString()], slippageBps: settings.slippageBps }, ac.signal);
        if (run !== runRef.current) return;
        const r0 = q.results[0]!;
        if (!r0.ok) failure = FAILURE_TEXT[r0.code] ?? r0.message;
        setQuotes((prev) => { const n = new Map(prev); n.set(qKey(selAsset.mint, selRow.amount, settings.slippageBps), r0); return n; });
        setRequestCount((c) => c + q.meta.requests);
      }
      setSnap(h.snapshot); setPrices(newPrices); setPhase(nextPhase);
      setRequestCount((c) => c + h.meta.requests + p.meta.requests);
      setBefore({ ...snapBefore, at: new Date().toISOString(), reason: out.reason,
        outcome: out.state === 'invalidated' ? 'This amount is now above your limit, so the old quote no longer applies.'
          : out.state === 'target-held' ? 'Your USDC now covers the target at this moment — no sale needed.'
          : out.state === 'input-error' ? 'Your rule for this token no longer fits the new balance.'
          : failure ? `Re-quote failed: ${failure}` : 'Same amount, re-quoted with the new balances and price.' });
      setAnnounce('Refresh finished.');
    } catch (e) { if ((e as Error).name !== 'AbortError') setLoadError((e as Error).message); }
    finally { if (run === runRef.current) setBusy(null); }
  };

  const candidates = snap?.holdings.filter((h) => h.candidate) ?? [];
  const others = snap?.holdings.filter((h) => !h.candidate && h.mint !== USDC_MINT) ?? [];
  const C = snap?.usdcRaw == null ? null : BigInt(snap.usdcRaw);
  const T = parsed?.targetRaw ?? null;
  const selQ = selRow?.result?.ok ? selRow.result.quote : null;
  const anyFailed = rows.some((r) => r.failed > 0);
  const shares = new Set(candidates.map((h) => (settings.rules[h.mint!] ?? DEFAULT_RULE).maxSharePct));
  const shareText = shares.size === 1 ? `Sell ≤ ${[...shares][0]}% of each token` : 'Custom limit per token';
  const kept = candidates.filter((h) => (settings.rules[h.mint!] ?? DEFAULT_RULE).keep).length;
  const scale = rows.reduce((m, r) => r.rows.reduce((mm, x) => (x.result?.ok && BigInt(x.result.quote.outRaw) > mm ? BigInt(x.result.quote.outRaw) : mm), m), plan?.R ?? 0n) * 11n / 10n;

  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      <header className="top">
        <div className="wrap">
          <div className="brand"><span className="logo" aria-hidden="true">◐</span>CashRun</div>
          {snap && (
            <div className="row">
              <span className={`mode ${mode === 'live' ? 'live' : 'rec'}`} data-testid="mode-label">{MODE_LABEL[mode]}</span>
              {mode !== 'live' && <button className="ghost small-btn" onClick={() => setClockOffsetMs((o) => o + 60_000)} title="Recorded data run on a recording clock. This moves it forward.">⏱ Let 60 s pass</button>}
            </div>
          )}
        </div>
      </header>
      <main id="main" className="wrap">
        <p className="sr" aria-live="polite">{announce}</p>
        {!snap ? (
          <section className="start" aria-labelledby="start-h">
            <HeroArt />
            <h1 id="start-h">How much USDC do you need in total?</h1>
            <p className="lede">See which token you could sell — and whether the quote is fair — before you swap anything.</p>
            <div className="card stack">
              <label htmlFor="addr">Your public Solana address</label>
              <div className="row nowrap grow">
                <input id="addr" type="text" autoComplete="off" spellCheck={false} value={address} maxLength={64} onChange={(e) => setAddress(e.target.value)} aria-invalid={!!addressError} aria-describedby={addressError ? 'addr-err' : 'addr-help'} />
                <button className="primary" onClick={startLive} disabled={!!busy}>Read this address</button>
              </div>
              <div id="addr-help" className="hint">Read-only. No wallet connection, no signing.</div>
              {addressError && <div id="addr-err" className="field-error">{addressError}</div>}
            </div>
            <div className="row center">
              <button onClick={() => startSample('sample')} disabled={!!busy}>Open sample</button>
              <button className="ghost" onClick={() => startSample('sample-missing-price')} disabled={!!busy}>Sample with a missing price (injected)</button>
            </div>
            <p className="hint center">The sample is a made-up wallet with real prices and quotes recorded on 2 Dec 2026.</p>
            {busy && <p role="status" className="center">{busy}</p>}
            {loadError && <div className="error" role="alert">Could not load: {loadError} <button className="link" onClick={() => void load(mode, address)}>Try again</button></div>}
          </section>
        ) : (
          <>
            <section className="card goal" aria-labelledby="goal-h">
              <h1 id="goal-h" className="sr">How much USDC do you need in total?</h1>
              <div className="goal-head">
                <div>
                  <div className="big" data-testid="still-needed">{plan?.status === 'usdc-unknown' ? 'USDC balance unknown' : plan?.R === 0n ? 'Target already held' : plan?.R != null ? `${usd(plan.R, 'ceil')} USDC to go` : '—'}</div>
                  <div className="hint">You have <b data-testid="available">{C === null ? 'unknown' : `${usd(C, 'floor')} USDC`}</b></div>
                </div>
                <div className="target-in">
                  <label htmlFor="target">Target (total)</label>
                  <div className="row nowrap"><input id="target" type="text" inputMode="decimal" value={settings.target} onChange={(e) => updateSettings((s) => ({ ...s, target: e.target.value }))} aria-invalid={errorsByField.has('target')} /><span>USDC</span></div>
                </div>
              </div>
              {C !== null && T !== null && <GoalBar have={C} target={T} addMin={selRow?.Leff ?? null} addExp={selQ ? BigInt(selQ.outRaw) : null} />}
              {errorsByField.has('target') && <div className="field-error">{errorsByField.get('target')}</div>}
            </section>

            <section className="rulesbar" aria-label="Your rules">
              <span className="pill">{shareText}</span>
              <span className="pill">Price gap ≤ {settings.gapPct}%</span>
              <span className="pill">Slippage {(settings.slippageBps / 100).toFixed(1)}%</span>
              {kept > 0 && <span className="pill">Keeping {kept}</span>}
              <button className="link" aria-expanded={editRules} aria-controls="rules" onClick={() => setEditRules((x) => !x)}>{editRules ? 'Done' : 'Edit rules'}</button>
            </section>
            {editRules && (
              <section id="rules" className="card rules" aria-label="Edit rules">
                <div className="grid2">
                  <div>
                    <label htmlFor="gap">Max price gap vs CoinGecko (%)</label>
                    <input id="gap" type="text" inputMode="decimal" value={settings.gapPct} onChange={(e) => updateSettings((s) => ({ ...s, gapPct: e.target.value }))} aria-invalid={errorsByField.has('gapPct')} aria-describedby="gap-h" />
                    <div id="gap-h" className="hint">Measured on the minimum you would receive. Demo default, not advice.</div>
                    {errorsByField.has('gapPct') && <div className="field-error">{errorsByField.get('gapPct')}</div>}
                  </div>
                  <div>
                    <label htmlFor="slip">Slippage you accept</label>
                    <select id="slip" value={settings.slippageBps} onChange={(e) => updateSettings((s) => ({ ...s, slippageBps: Number(e.target.value) }))}>
                      {[0, 10, 30, 50, 100].map((b) => <option key={b} value={b}>{(b / 100).toFixed(1)}%</option>)}
                    </select>
                  </div>
                </div>
                {candidates.map((h) => {
                  const r = settings.rules[h.mint!] ?? DEFAULT_RULE;
                  const id = h.mint!.slice(0, 6);
                  const err = (f: string) => errorsByField.get(`rule.${h.mint}.${f}`);
                  return (
                    <div key={h.mint} className="rule-row">
                      <div className="row nowrap"><TokenCoin mint={h.mint!} symbol={h.symbol} size={28} /><strong>{h.symbol}</strong></div>
                      <div><label htmlFor={`f-${id}`}>Sell up to (%)</label><input id={`f-${id}`} type="text" inputMode="decimal" value={r.maxSharePct} onChange={(e) => setRule(h.mint!, { maxSharePct: e.target.value })} aria-invalid={!!err('maxSharePct')} />{err('maxSharePct') && <div className="field-error">{err('maxSharePct')}</div>}</div>
                      <div><label htmlFor={`k-${id}`}>Always keep ({h.symbol})</label><input id={`k-${id}`} type="text" inputMode="decimal" value={r.minKeep} onChange={(e) => setRule(h.mint!, { minKeep: e.target.value })} aria-invalid={!!err('minKeep')} />{err('minKeep') && <div className="field-error">{err('minKeep')}</div>}</div>
                      <div><label htmlFor={`a-${id}`}>Sell at most ({h.symbol}, optional)</label><input id={`a-${id}`} type="text" inputMode="decimal" value={r.maxAmount} onChange={(e) => setRule(h.mint!, { maxAmount: e.target.value })} aria-invalid={!!err('maxAmount')} />{err('maxAmount') && <div className="field-error">{err('maxAmount')}</div>}</div>
                    </div>
                  );
                })}
              </section>
            )}

            <div className="actions">
              <button className="primary big-btn" onClick={() => void compare()} disabled={!!busy || !plan || !!parsed?.errors.length || plan.status !== 'needs-usdc'}>Compare options</button>
              {anyFailed && <button onClick={retryFailed} disabled={!!busy}>Retry failed requests</button>}
              <span role="status" className="hint">{busy ?? (parsed?.errors.length ? `Fix: ${parsed.errors[0]!.message}` : plan?.status === 'target-held' ? 'You already hold the target — nothing to sell.' : compared && rows.some((r) => r.display === 'pending') ? 'Rules changed — compare again.' : 'Each token is checked on its own, at up to 3 amounts.')}</span>
            </div>

            <div className="board">
              <section className="cards" aria-label="Options">
                {rows.map((a) => <OptionCard key={a.mint} a={a} R={plan?.R ?? null} scale={scale} selected={selected} keep={(settings.rules[a.mint] ?? DEFAULT_RULE).keep}
                  onKeep={(k) => setRule(a.mint, { keep: k })} onPick={(amt) => { setSelected({ mint: a.mint, amount: amt.toString() }); if (typeof window !== 'undefined' && window.matchMedia('(max-width: 960px)').matches) setTimeout(() => document.getElementById('trade-h')?.parentElement?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }), 50); }} />)}
              </section>
              <aside className="card tradecard" aria-labelledby="trade-h">
                <h2 id="trade-h" className="sr">Selected option</h2>
                {!selAsset || !selRow ? (
                  <div className="empty-trade"><p>Tap a dot on a token to see that sale.</p></div>
                ) : (
                  <Trade a={selAsset} row={selRow} R={plan?.R ?? null} G={parsed?.G ?? null} prices={prices} snap={snap} nowMs={nowMs} onRefresh={() => void refreshSelected()} busy={!!busy} before={before} />
                )}
              </aside>
            </div>

            <section className="more">
              <details><summary>{others.length} holdings not used</summary><ul className="hint">{others.map((h) => <li key={h.mint ?? 'sol'}><b>{h.symbol}</b>: {h.reason}</li>)}</ul></details>
              <details><summary>What was read</summary><ul className="hint"><li>{snap.source}</li><li>USDC: {snap.coverage.usdc} · all holdings: {snap.coverage.allHoldings}</li>{snap.coverage.notes.map((n, i) => <li key={i}>{n}</li>)}<li>Requests this session: {requestCount}</li></ul></details>
              <button className="ghost" onClick={() => { cancelRun(); setSnap(null); setQuotes(new Map()); setSelected(null); setBefore(null); }}>Start over</button>
            </section>
          </>
        )}
      </main>
      <footer className="foot">
        <div className="wrap">
          <span>Price data by <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">CoinGecko</a> · quotes by Jupiter · balances via Solana RPC.</span>{' '}
          <details className="inline"><summary>Where requests go</summary><span>Your browser talks only to this server. The server calls Solana RPC, the CoinGecko API and Jupiter /swap/v2/order without a wallet. Keys stay on the server; addresses and results are not stored.</span></details>{' '}
          <span>Not financial advice. CashRun never executes, signs or sends transactions.</span>
        </div>
      </footer>
    </>
  );
}

function OptionCard({ a, R, scale, selected, keep, onKeep, onPick }: { a: AssetRow; R: bigint | null; scale: bigint; selected: Selected; keep: boolean; onKeep: (k: boolean) => void; onPick: (amount: bigint) => void }) {
  const card = CARD[a.display];
  const label = a.display === 'needs-refresh' && a.staleItems.includes('balance') ? 'Balance read is old — compare again' : card.label;
  const best = a.rows.filter((r) => r.assessment?.overall === 'meets-quote-conditions').sort((x, y) => (x.amount < y.amount ? -1 : 1))[0];
  const largest = [...a.rows].reverse().find((r) => r.assessment);
  const failedRow = a.rows.find((r) => r.result && !r.result.ok);
  const pct = (q: bigint) => (a.B > 0n ? Number((q * 1000n) / a.B) / 10 : 0);
  let line: string;
  if (best) line = `Smallest checked sale that works: ≈${approx(best.amount, a.decimals)} ${a.symbol} (${pct(best.amount)}% of it)`;
  else if (a.display === 'does-not-meet' && largest?.Leff != null && R != null && largest.Leff < R) line = `Even your sell limit is ${usd(R - largest.Leff, 'ceil')} USDC short`;
  else if (a.display === 'does-not-meet') line = 'Price gap is above your limit at the checked amounts';
  else if (a.display === 'insufficient-data') line = a.rows.some((r) => r.assessment?.price.status === 'unknown') ? 'Reference price missing — the price gap can’t be checked' : failedRow?.result && !failedRow.result.ok ? (FAILURE_TEXT[failedRow.result.code] ?? 'A quote failed') : 'Some data could not be confirmed';
  else if (a.display === 'needs-refresh') line = 'Data are older than the freshness limit';
  else if (a.display === 'pending') line = 'Press Compare options to check up to 3 amounts';
  else if (a.display === 'excluded') line = `You keep all ${a.symbol}`;
  else if (a.display === 'not-compared') line = 'Only 3 tokens per run — keep another to compare this one';
  else line = a.reason ?? '';
  const dots = a.rows.map((r) => { const v = rowVerdict(r); return { amount: r.amount, v: v.v, label: `Select ${exact(r.amount, a.decimals)} ${a.symbol}: ${v.label}` }; });
  return (
    <article className={`card option ${card.v}`} data-testid={`asset-${a.symbol}`}>
      <div className="opt-head">
        <TokenCoin mint={a.mint} symbol={a.symbol} />
        <div className="opt-title"><h3>{a.symbol}</h3><span className="hint">{approx(a.B, a.decimals)} held</span></div>
        <Chip v={card.v}>{label}</Chip>
      </div>
      {a.display !== 'excluded' && a.qMax !== null && <SellTrack balance={a.B} limit={a.qMax} symbol={a.symbol} dots={dots} onPick={onPick} selected={selected?.mint === a.mint ? selected.amount : undefined} />}
      {(() => { const rep = best ?? largest; const rq = rep?.result?.ok ? rep.result.quote : null; return rq && rep?.Leff != null ? <ResultBullet min={rep.Leff} exp={BigInt(rq.outRaw)} need={R} scale={scale} /> : null; })()}
      <p className="opt-line">{line}</p>
      {a.note && /account/.test(a.note) && <p className="hint">⚠ {a.note}</p>}
      <label className="switch"><input type="checkbox" checked={keep} onChange={(e) => onKeep(e.target.checked)} /><span className="sr">Keep all {a.symbol} (do not sell)</span><span aria-hidden="true">Keep all</span></label>
    </article>
  );
}

function Trade({ a, row, R, G, prices, snap, nowMs, onRefresh, busy, before }: {
  a: { mint: string; symbol: string; decimals: number; B: bigint; qMax: bigint | null }; row: AmountRow; R: bigint | null; G: Decimal | null;
  prices: Map<string, ReferencePrice>; snap: BalanceSnapshot; nowMs: number; onRefresh: () => void; busy: boolean; before: Before | null;
}) {
  const q = row.result?.ok ? row.result.quote : null;
  const as = row.assessment;
  const v = rowVerdict(row);
  const pi = prices.get(a.mint); const pu = prices.get(USDC_MINT);
  const age = q ? Math.max(0, Math.round((nowMs - Date.parse(q.fetchedAt)) / 1000)) : null;
  const icon = (s?: string) => (s === 'pass' ? '✓' : s === 'fail' ? '✕' : '?');
  const cls = (s?: string) => (s === 'pass' ? 'meets' : s === 'fail' ? 'fail' : 'unknown');
  return (
    <div className="stack" data-testid="trade">
      <div className="row between"><strong className="trade-title">Sell ≈{approx(row.amount, a.decimals)} {a.symbol}</strong><Chip v={v.v}>{as?.overall === 'meets-quote-conditions' ? 'Quote meets your conditions' : v.label}</Chip></div>
      {q && row.Leff != null ? <TradePicture mint={a.mint} symbol={a.symbol} sell={approx(row.amount, a.decimals)} need={R} min={row.Leff} exp={BigInt(q.outRaw)} /> : <p className="hint">{row.result && !row.result.ok ? FAILURE_TEXT[row.result.code] ?? row.result.message : 'No quote for this amount yet.'}</p>}
      {as && (
        <ul className="checks">
          <li className={cls(as.holding.status)}><span aria-hidden="true">{icon(as.holding.status)}</span> Within your rules</li>
          <li className={cls(as.target.status)}><span aria-hidden="true">{icon(as.target.status)}</span> {R != null ? `Covers the ${usd(R, 'ceil')} USDC to go` : 'Covers what is still needed'}{as.target.status !== 'pass' ? ` — ${as.target.reason.toLowerCase()}` : ''}</li>
          <li className={cls(as.price.status)}><span aria-hidden="true">{icon(as.price.status)}</span> Fair vs CoinGecko <GapGauge gap={as.gMinimum} limit={G} /> <span className="hint">{gapText(as.gMinimum)} gap · limit {G ? `${G.mul(100).toFixed(2)}%` : '—'}</span></li>
        </ul>
      )}
      <p className="limits-line"><span aria-hidden="true">ⓘ</span> A quote{q ? ` at ${time(q.fetchedAt)}` : ''}, not a trade or a guarantee. SOL network fees are not included.</p>
      {as?.stale.length ? <p className="warn">Old data: {as.stale.join(', ')}. Refresh before relying on it.</p> : null}
      <div className="row"><button className="primary" onClick={onRefresh} disabled={busy}>Refresh this quote</button>{age !== null && <span className="hint">quote {age} s old</span>}</div>
      {before && <RefreshResult before={before} R={R} B={a.B} qMax={a.qMax} now={row} symbol={a.symbol} decimals={a.decimals} />}
      <details>
        <summary>Numbers &amp; sources</summary>
        <dl className="kv">
          <dt>Mint</dt><dd className="mono">{a.mint} · <a href={solscanToken(a.mint)} target="_blank" rel="noopener noreferrer">Open mint details</a></dd>
          <dt>Sell (exact)</dt><dd>{exact(row.amount, a.decimals)} {a.symbol} · leaves {exact(a.B - row.amount < 0n ? 0n : a.B - row.amount, a.decimals)}</dd>
          <dt>Still needed (R)</dt><dd>{R === null ? 'unknown' : `${exact(R, USDC_DECIMALS)} USDC`}</dd>
          <dt>Expected (Q)</dt><dd>{q ? `${exact(q.outRaw, USDC_DECIMALS)} USDC` : '—'}</dd>
          <dt>Minimum (L)</dt><dd>{q ? `${exact(q.minOutRaw, USDC_DECIMALS)} USDC as quoted` : '—'}{row.slippageApplied && row.Leff != null && q ? `; ${exact(row.Leff, USDC_DECIMALS)} USDC after your ${(q.slippageBpsRequested / 100).toFixed(1)}% slippage (quote returned ${q.slippageBpsReturned} bps)` : ''}</dd>
          <dt>Gap on L / on Q</dt><dd>{as ? `${gapText(as.gMinimum)} / ${gapText(as.gExpected)}` : '—'}</dd>
          <dt>Reference prices</dt><dd>{a.symbol} {pi?.usd ? `$${pi.usd}` : 'missing'} · USDC {pu?.usd ? `$${pu.usd}` : 'missing'} — CoinGecko as of {time(pi?.sourceAsOf)}, fetched {time(pi?.fetchedAt)}</dd>
          <dt>Route</dt><dd>{q ? `${q.router ?? '?'}: ${q.routeLabels.join(' → ') || '—'}` : '—'}</dd>
          <dt>Fee</dt><dd>{q?.fee.feeBps != null ? `Jupiter reports ${q.fee.feeBps} bps; Q and L are Jupiter's output amounts (fee already taken — verified on metis routes)` : 'not reported'}</dd>
          <dt>Price impact</dt><dd>{q?.priceImpact ? `${q.priceImpact.value.toFixed(3)} percentage points (Jupiter)` : '—'}</dd>
          <dt>Times</dt><dd>quote {time(q?.fetchedAt)} · balances {time(snap.fetchedAt)}{snap.slot ? ` (slot ${snap.slot})` : ''}</dd>
          <dt>Source</dt><dd>{q?.source ?? '—'} · {MODE_LABEL[snap.mode]}</dd>
        </dl>
      </details>
      <details>
        <summary>What this does not include</summary>
        <ul className="hint">{(as?.limits ?? []).map((l) => <li key={l}>{l}</li>)}<li>Only up to 3 amounts per token are checked; options are alternatives, never added together.</li><li>Reads at different moments are not one snapshot.</li></ul>
      </details>
    </div>
  );
}

function RefreshResult({ before, R, B, qMax, now, symbol, decimals }: { before: Before; R: bigint | null; B: bigint; qMax: bigint | null; now: AmountRow; symbol: string; decimals: number }) {
  const v = now.assessment ? ROW[now.assessment.overall]! : { v: 'unknown' as Verdict, label: 'no current quote' };
  const invalid = before.reason === 'amount-above-new-limit';
  const cell = (k: string, o: string, n: string) => <tr key={k}><th scope="row">{k}</th><td>{o}</td><td>{n}</td></tr>;
  return (
    <div className={`refresh ${invalid ? 'fail' : ''}`} data-testid="refresh-diff">
      <div className="row between"><strong>After refresh</strong><span className="hint">{time(before.at)}</span></div>
      <p>{before.outcome}</p>
      <div className="vs" aria-label={`Before: ${before.label}. Now: ${invalid ? 'Invalidated' : v.label}.`}>
        <Chip v={before.v}>{before.label}</Chip><span aria-hidden="true">→</span><Chip v={invalid ? 'fail' : v.v}>{invalid ? 'Invalidated' : v.label}</Chip>
      </div>
      <details><summary>What changed</summary>
        <table className="diff"><thead><tr><th>Item</th><th>Before</th><th>Now</th></tr></thead><tbody>
          {cell('USDC to go', before.R == null ? '—' : usd(before.R, 'ceil'), R == null ? '—' : usd(R, 'ceil'))}
          {cell(`${symbol} held`, approx(before.B, decimals), approx(B, decimals))}
          {cell('Sell limit', before.qMax == null ? '—' : approx(before.qMax, decimals), qMax == null ? '—' : approx(qMax, decimals))}
          {cell('At least (USDC)', before.min == null ? '—' : usd(before.min, 'floor'), now.Leff == null ? '—' : usd(now.Leff, 'floor'))}
        </tbody></table>
      </details>
    </div>
  );
}
