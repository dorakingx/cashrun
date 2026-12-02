'use client';
// CashRun main screen. Read-only: no wallet connection, no signing, no swap.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatRaw, ratioToPercentString, rawToDecimal } from '@/domain/amounts';
import { OVERALL_LABEL } from '@/domain/assess';
import { USDC_DECIMALS, USDC_MINT, solscanToken } from '@/domain/assets';
import { FAILURE_TEXT } from '@/domain/errors';
import { evaluate, qKey, type AssetRow, type AssetState } from '@/domain/evaluate';
import { freshness } from '@/domain/freshness';
import { DEFAULT_RULE, DEFAULT_SETTINGS, fmtUsd, parseSettings, planComparison, usablePrice, type RuleInput, type Settings } from '@/domain/plan';
import { refreshCheck } from '@/domain/refresh';
import type { BalanceSnapshot, Mode, Phase, QuoteResult, QuoteSnapshot, ReferencePrice, RunMeta } from '@/domain/types';
import { Chart } from './Chart';

const MODE_LABEL: Record<Mode, string> = {
  live: 'Live data',
  sample: 'Recorded snapshot · synthetic wallet',
  'sample-missing-price': 'Recorded snapshot · injected missing price',
};
const STATE_LABEL: Record<AssetState, string> = {
  ...OVERALL_LABEL,
  pending: 'Not checked yet',
  'not-compared': 'Not compared in this run',
  'no-amount': 'Nothing to quote',
  'input-error': 'Fix the rule first',
};
const STATE_CLASS: Record<AssetState, string> = {
  'meets-quote-conditions': 'meets', 'does-not-meet': 'fail', 'insufficient-data': 'unknown', 'needs-refresh': 'stale',
  excluded: '', pending: '', 'not-compared': '', 'no-amount': '', 'input-error': 'fail',
};
const STATE_ICON: Record<AssetState, string> = {
  'meets-quote-conditions': '✓', 'does-not-meet': '✕', 'insufficient-data': '?', 'needs-refresh': '↻',
  excluded: '–', pending: '…', 'not-compared': '–', 'no-amount': '–', 'input-error': '!',
};

type Selected = { mint: string; amount: string } | null;
type RefreshReport = {
  at: string;
  old: { usdcRaw: string | null; B: string; R: string | null; qMax: string | null; Q: string | null; L: string | null; gMin: string | null; state: string; priceUsd: string | null };
  next: { usdcRaw: string | null; B: string; R: string | null; qMax: string | null; Q: string | null; L: string | null; gMin: string | null; state: string; priceUsd: string | null };
  outcome: string;
  reason: string | null;
};

async function post<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(j?.error?.message ?? `HTTP ${r.status}`), { field: j?.error?.field });
  return j as T;
}

const usdc = (raw: string | bigint | null | undefined) => (raw === null || raw === undefined ? '—' : `${formatRaw(BigInt(raw), USDC_DECIMALS)} USDC`);
const tok = (raw: bigint | string, d: number, sym: string) => `${formatRaw(BigInt(raw), d)} ${sym}`;
const pct = (g: { toString(): string } | null | undefined) => (g ? `${ratioToPercentString(g as never, 2)}%` : 'unknown');
const time = (iso: string | null | undefined) => (iso ? `${new Date(iso).toISOString().slice(11, 19)} UTC` : 'not stated');

export default function CashRunApp() {
  const [mode, setMode] = useState<Mode>('sample');
  const [address, setAddress] = useState('');
  const [addressError, setAddressError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('initial');
  const [snap, setSnap] = useState<BalanceSnapshot | null>(null);
  const [snapMeta, setSnapMeta] = useState<RunMeta | null>(null);
  const [prices, setPrices] = useState<Map<string, ReferencePrice>>(new Map());
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [quotes, setQuotes] = useState<Map<string, QuoteResult>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Selected>(null);
  const [refreshReport, setRefreshReport] = useState<RefreshReport | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [tick, setTick] = useState(() => Date.now());
  const [announce, setAnnounce] = useState('');
  const [compared, setCompared] = useState(false);
  const [requestCount, setRequestCount] = useState(0);
  const runRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => { const t = setInterval(() => setTick(Date.now()), 2000); return () => clearInterval(t); }, []);

  // Clock: live = wall clock; recorded = paused at the latest recorded fetch, plus explicit "let time pass".
  const nowMs = useMemo(() => {
    if (mode === 'live') return tick;
    const times: number[] = [];
    if (snap) times.push(Date.parse(snap.fetchedAt));
    for (const p of prices.values()) times.push(Date.parse(p.fetchedAt));
    for (const q of quotes.values()) if (q.ok) times.push(Date.parse(q.quote.fetchedAt));
    return (times.length ? Math.max(...times) : tick) + clockOffsetMs;
  }, [mode, tick, snap, prices, quotes, clockOffsetMs]);

  const parsed = useMemo(() => (snap ? parseSettings(settings, snap.holdings) : null), [settings, snap]);
  const plan = useMemo(() => (snap && parsed ? planComparison(snap, prices, parsed) : null), [snap, prices, parsed]);
  const rows = useMemo(() => (snap && parsed && plan && parsed.G ? evaluate({ snap, prices, parsed, plan, quotes, slippageBps: settings.slippageBps, nowMs, usdcMint: USDC_MINT }) : []), [snap, parsed, plan, prices, quotes, settings.slippageBps, nowMs]);
  const errorsByField = useMemo(() => new Map((parsed?.errors ?? []).map((e) => [e.field, e.message])), [parsed]);

  const cancelRun = () => { abortRef.current?.abort(); abortRef.current = null; runRef.current++; };

  const load = useCallback(async (m: Mode, addr: string, ph: Phase = 'initial') => {
    cancelRun();
    setLoadError(null); setAddressError(null);
    if (m === 'live' && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr.trim())) { setAddressError('Enter a Solana address: 32–44 base58 characters (no 0, O, I or l).'); return; }
    const ac = new AbortController(); abortRef.current = ac; const run = runRef.current;
    setBusy('Reading balances (1 of 2)…');
    try {
      const h = await post<{ snapshot: BalanceSnapshot; meta: RunMeta }>('/api/holdings', { mode: m, phase: ph, address: m === 'live' ? addr.trim() : '' }, ac.signal);
      if (run !== runRef.current) return;
      setBusy('Reading reference prices (2 of 2)…');
      const mints = h.snapshot.holdings.filter((x) => x.candidate && x.mint).map((x) => x.mint!).slice(0, 7);
      const p = await post<{ prices: ReferencePrice[]; meta: RunMeta }>('/api/prices', { mode: m, phase: ph, mints: mints.length ? mints : [USDC_MINT] }, ac.signal);
      if (run !== runRef.current) return;
      setSnap(h.snapshot); setSnapMeta(h.meta); setPrices(new Map(p.prices.map((x) => [x.mint, x])));
      setRequestCount((c) => c + h.meta.requests + p.meta.requests);
      setAnnounce(`Loaded ${h.snapshot.holdings.length} holdings and ${p.prices.filter((x) => x.status === 'ok').length} reference prices.`);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      const err = e as Error & { field?: string };
      if (err.field === 'address') setAddressError(err.message); else setLoadError(err.message);
    } finally {
      if (run === runRef.current) setBusy(null);
    }
  }, []);

  const startSample = (m: Mode) => {
    setMode(m); setPhase('initial'); setQuotes(new Map()); setSelected(null); setRefreshReport(null); setClockOffsetMs(0); setCompared(false); setSettings(DEFAULT_SETTINGS);
    void load(m, '', 'initial');
  };
  const startLive = () => {
    setMode('live'); setPhase('initial'); setQuotes(new Map()); setSelected(null); setRefreshReport(null); setClockOffsetMs(0); setCompared(false); setSettings(DEFAULT_SETTINGS);
    void load('live', address, 'initial');
  };

  const fetchQuotes = useCallback(async (targets: { mint: string; amounts: bigint[] }[], ph: Phase) => {
    cancelRun();
    const ac = new AbortController(); abortRef.current = ac; const run = runRef.current;
    const total = targets.reduce((n, t) => n + t.amounts.length, 0);
    let done = 0;
    setBusy(`Requesting quotes: 0 of ${total} answered`);
    for (const t of targets) {
      try {
        const r = await post<{ results: QuoteResult[]; meta: RunMeta }>('/api/quote', { mode, phase: ph, runId: `r${run}`, inputMint: t.mint, amounts: t.amounts.map(String), slippageBps: settings.slippageBps }, ac.signal);
        if (run !== runRef.current) return; // inputs changed: discard late answers
        setQuotes((prev) => { const n = new Map(prev); r.results.forEach((x) => n.set(qKey(t.mint, x.amount, settings.slippageBps), x)); return n; });
        setRequestCount((c) => c + r.meta.requests);
        done += t.amounts.length;
        setBusy(`Requesting quotes: ${done} of ${total} answered`);
      } catch (e) {
        if ((e as Error).name === 'AbortError' || run !== runRef.current) return;
        const at = new Date().toISOString();
        setQuotes((prev) => { const n = new Map(prev); t.amounts.forEach((a) => n.set(qKey(t.mint, a, settings.slippageBps), { ok: false, amount: a.toString(), code: 'network', message: (e as Error).message, retryable: true, at })); return n; });
        done += t.amounts.length;
      }
    }
    if (run === runRef.current) { setBusy(null); setAnnounce(`Quotes updated: ${done} of ${total} amounts answered.`); }
  }, [mode, settings.slippageBps]);

  const compare = () => {
    if (!plan || !parsed || parsed.errors.length) return;
    setCompared(true); setRefreshReport(null);
    const targets = plan.assets.filter((a) => a.state === 'quote').map((a) => ({ mint: a.mint, amounts: a.amounts.filter((q) => !quotes.has(qKey(a.mint, q, settings.slippageBps)) || (() => { const r = quotes.get(qKey(a.mint, q, settings.slippageBps)); return !r || !r.ok || freshness('quote', Date.parse(r.quote.fetchedAt), nowMs) === 'stale'; })()) })).filter((t) => t.amounts.length);
    if (!targets.length) { setAnnounce('All checked amounts already have fresh quotes.'); return; }
    // drop stale entries for amounts being re-requested
    setQuotes((prev) => { const n = new Map(prev); targets.forEach((t) => t.amounts.forEach((a) => n.delete(qKey(t.mint, a, settings.slippageBps)))); return n; });
    void fetchQuotes(targets, phase);
  };

  const retryFailed = () => {
    const targets = rows.filter((r) => r.failed > 0).map((r) => ({ mint: r.mint, amounts: r.rows.filter((x) => x.result && !x.result.ok).map((x) => x.amount) }));
    setQuotes((prev) => { const n = new Map(prev); targets.forEach((t) => t.amounts.forEach((a) => n.delete(qKey(t.mint, a, settings.slippageBps)))); return n; });
    void fetchQuotes(targets, phase);
  };

  const updateSettings = (fn: (s: Settings) => Settings) => {
    cancelRun(); setBusy(null);
    setSettings(fn);
    setRefreshReport(null);
  };
  const setRule = (mint: string, patch: Partial<RuleInput>) => updateSettings((s) => ({ ...s, rules: { ...s.rules, [mint]: { ...(s.rules[mint] ?? DEFAULT_RULE), ...patch } } }));

  const sel = useMemo(() => {
    if (!selected) return null;
    const a = rows.find((r) => r.mint === selected.mint);
    const row = a?.rows.find((x) => x.amount.toString() === selected.amount);
    return a && row ? { a, row } : null;
  }, [selected, rows]);

  // Refresh this quote: re-read USDC + asset balance + prices, recompute, re-quote the same amount if still allowed.
  const refreshSelected = async () => {
    if (!sel || !snap || !parsed || parsed.targetRaw === null) return;
    const { a, row } = sel;
    const before = row.result?.ok ? row.result.quote : null;
    const oldPrice = prices.get(a.mint)?.usd ?? null;
    const oldState = row.assessment?.overall ?? a.display;
    const nextPhase: Phase = mode === 'live' ? 'initial' : 'refresh';
    cancelRun();
    const ac = new AbortController(); abortRef.current = ac; const run = runRef.current;
    setBusy('Refreshing: balances…');
    try {
      const h = await post<{ snapshot: BalanceSnapshot; meta: RunMeta }>('/api/holdings', { mode, phase: nextPhase, address: mode === 'live' ? snap.owner : '' }, ac.signal);
      setBusy('Refreshing: reference prices…');
      const p = await post<{ prices: ReferencePrice[]; meta: RunMeta }>('/api/prices', { mode, phase: nextPhase, mints: [a.mint] }, ac.signal);
      if (run !== runRef.current) return;
      const newPrices = new Map(prices); p.prices.forEach((x) => newPrices.set(x.mint, x));
      const hold = h.snapshot.holdings.find((x) => x.mint === a.mint);
      const newParsed = parseSettings(settings, h.snapshot.holdings);
      const rule = newParsed.rules.get(a.mint);
      const outcome = hold && rule ? refreshCheck({ targetRaw: parsed.targetRaw, usdcRaw: h.snapshot.usdcRaw === null ? null : BigInt(h.snapshot.usdcRaw), B: BigInt(hold.raw), rule, q: row.amount }) : { R: null, qMax: null, state: 'input-error' as const, reason: hold ? 'rule-error' : 'asset no longer held' };
      let fresh: QuoteSnapshot | null = null;
      let failure: string | null = null;
      if (outcome.state === 'requote') {
        setBusy('Refreshing: quote for the same amount…');
        const q = await post<{ results: QuoteResult[]; meta: RunMeta }>('/api/quote', { mode, phase: nextPhase, runId: `f${run}`, inputMint: a.mint, amounts: [row.amount.toString()], slippageBps: settings.slippageBps }, ac.signal);
        if (run !== runRef.current) return;
        const r0 = q.results[0]!;
        setRequestCount((c) => c + h.meta.requests + p.meta.requests + q.meta.requests);
        if (r0.ok) fresh = r0.quote; else failure = FAILURE_TEXT[r0.code] ?? r0.message;
        setQuotes((prev) => { const n = new Map(prev); n.set(qKey(a.mint, row.amount, settings.slippageBps), r0); return n; });
      }
      setSnap(h.snapshot); setSnapMeta(h.meta); setPrices(newPrices); setPhase(nextPhase);
      const newPlan = planComparison(h.snapshot, newPrices, newParsed);
      const piNew = usablePrice(newPrices.get(a.mint));
      const { assessAmount: assess, quoteFacts } = await import('@/domain/assess');
      const newAssessment = fresh && newParsed.G ? assess({ R: newPlan.R, q: row.amount, qMax: outcome.qMax ?? 0n, inDecimals: a.decimals, supported: true, quote: quoteFacts(fresh.outRaw, fresh.minOutRaw), pI: piNew, pUsdc: newPlan.pUsdc, G: newParsed.G, fresh: { quote: true, price: true, balance: true } }) : null;
      setRefreshReport({
        at: new Date().toISOString(),
        old: { usdcRaw: snap.usdcRaw, B: a.B.toString(), R: plan?.R?.toString() ?? null, qMax: a.qMax?.toString() ?? null, Q: before?.outRaw ?? null, L: before?.minOutRaw ?? null, gMin: row.assessment?.gMinimum ? pct(row.assessment.gMinimum) : null, state: STATE_LABEL[oldState as AssetState] ?? String(oldState), priceUsd: oldPrice },
        next: { usdcRaw: h.snapshot.usdcRaw, B: hold?.raw ?? '0', R: outcome.R?.toString() ?? null, qMax: outcome.qMax?.toString() ?? null, Q: fresh?.outRaw ?? null, L: fresh?.minOutRaw ?? null, gMin: newAssessment?.gMinimum ? pct(newAssessment.gMinimum) : null, state: newAssessment ? STATE_LABEL[newAssessment.overall] : outcome.state === 'invalidated' ? 'Invalidated' : outcome.state === 'target-held' ? 'Target held' : failure ?? 'Not re-quoted', priceUsd: newPrices.get(a.mint)?.usd ?? null },
        outcome: outcome.state === 'invalidated' ? 'This amount is now above your holding limits, so the old quote no longer applies. Pick another option or edit your rules.'
          : outcome.state === 'target-held' ? 'Your USDC now covers the target at this observation; no sale is needed.'
          : outcome.state === 'input-error' ? 'Your rule for this asset no longer fits the new balance. Edit the rule.'
          : failure ? `Re-quote failed: ${failure}` : 'Re-quoted the same amount with the new balances and prices.',
        reason: outcome.reason,
      });
      setAnnounce('Refresh finished. See what changed.');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setLoadError((e as Error).message);
    } finally {
      if (run === runRef.current) setBusy(null);
    }
  };

  const candidates = snap?.holdings.filter((h) => h.candidate) ?? [];
  const others = snap?.holdings.filter((h) => !h.candidate && h.mint !== USDC_MINT) ?? [];
  const usdcPrice = prices.get(USDC_MINT);
  const showCompareHint = compared && rows.some((r) => r.display === 'pending');

  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      <header className="top">
        <div className="wrap">
          <div className="brand">CashRun<small>Compare token sales to reach a USDC target · read-only</small></div>
          {snap && <span className="mode" data-testid="mode-label">Data: <b>{MODE_LABEL[mode]}</b></span>}
        </div>
      </header>
      <main id="main" className="wrap">
        <p className="sr" aria-live="polite">{announce}</p>
        {!snap ? (
          <section className="start" aria-labelledby="start-h">
            <div>
              <h1 id="start-h">How much USDC do you need in total?</h1>
              <p className="muted">CashRun compares single-token partial sales on Solana that would bring your <strong>total</strong> USDC to a target, while keeping what you want to keep. It reads public data only: no wallet connection, no signing, no swaps.</p>
            </div>
            <div className="card stack">
              <h2>Use a public Solana address (live data)</h2>
              <div>
                <label htmlFor="addr">Wallet address</label>
                <input id="addr" type="text" inputMode="text" autoComplete="off" spellCheck={false} value={address} maxLength={64}
                  onChange={(e) => setAddress(e.target.value)} aria-invalid={!!addressError} aria-describedby={addressError ? 'addr-err' : 'addr-help'} />
                <div id="addr-help" className="small muted">Read via Solana RPC; prices via CoinGecko; quotes via Jupiter. The address is not stored.</div>
                {addressError && <div id="addr-err" className="field-error" role="alert">{addressError}</div>}
              </div>
              <div className="row"><button className="primary" onClick={startLive} disabled={!!busy}>Read this address</button></div>
            </div>
            <div className="card stack">
              <h2>Or open the sample</h2>
              <p className="small">A <strong>synthetic wallet</strong> (made-up balances) with <strong>real market data recorded</strong> on 2 Dec 2026 from CoinGecko and Jupiter. Works without keys. It is not a live result.</p>
              <div className="row">
                <button onClick={() => startSample('sample')} disabled={!!busy}>Open sample</button>
                <button onClick={() => startSample('sample-missing-price')} disabled={!!busy}>Sample with a missing price (injected)</button>
              </div>
            </div>
            {busy && <p role="status">{busy}</p>}
            {loadError && <div className="error" role="alert">Could not load: {loadError}. <button className="link" onClick={() => void load(mode, address)}>Try again</button></div>}
          </section>
        ) : (
          <>
            <section aria-labelledby="sum-h">
              <h1 id="sum-h">How much USDC do you need in total?</h1>
              <div className="summary" style={{ marginTop: 8 }}>
                <div className="card">
                  <label htmlFor="target" className="k">Target (total USDC to hold)</label>
                  <input id="target" type="text" inputMode="decimal" value={settings.target} onChange={(e) => updateSettings((s) => ({ ...s, target: e.target.value }))} aria-invalid={errorsByField.has('target')} aria-describedby="target-help target-err" />
                  <div id="target-help" className="n">Includes USDC you already hold.</div>
                  {errorsByField.has('target') && <div id="target-err" className="field-error">{errorsByField.get('target')}</div>}
                </div>
                <div className="card">
                  <div className="k">Available now (canonical USDC)</div>
                  <div className="v" data-testid="available">{snap.usdcRaw === null ? 'Not confirmed' : usdc(snap.usdcRaw)}</div>
                  <div className="n">Mint EPjF…Dt1v only · read {time(snap.fetchedAt)}{snap.slot ? ` · slot ${snap.slot}` : ''}</div>
                </div>
                <div className="card">
                  <div className="k">Still needed</div>
                  <div className="v" data-testid="still-needed">{plan?.status === 'usdc-unknown' ? 'Unknown' : plan?.R === null || plan?.R === undefined ? '—' : usdc(plan.R)}</div>
                  <div className="n">{plan?.status === 'target-held' ? 'At this observation you already hold the target. This is not a payment.' : plan?.status === 'usdc-unknown' ? 'USDC balance could not be confirmed, so this cannot be decided.' : 'Target − available, in USDC units (not USD value).'}</div>
                </div>
              </div>
              {snap.mode !== 'live' && (
                <p className="note small" style={{ marginTop: 8 }}>
                  {MODE_LABEL[snap.mode]}. Market data recorded {time(snapMeta?.recordedAt)} on 2 Dec 2026. Freshness is judged on a <strong>recording clock</strong> paused at the latest recorded read{clockOffsetMs ? ` + ${clockOffsetMs / 1000} s` : ''}.{' '}
                  <button className="link" onClick={() => setClockOffsetMs((o) => o + 60_000)}>Let 60 s pass on the recording clock</button>
                </p>
              )}
            </section>

            <div className="layout">
              <section className="card stack" aria-labelledby="rules-h">
                <h2 id="rules-h">Your conditions</h2>
                <div>
                  <label htmlFor="gap">Max gap vs reference price, on the minimum output (%)</label>
                  <input id="gap" type="text" inputMode="decimal" value={settings.gapPct} onChange={(e) => updateSettings((s) => ({ ...s, gapPct: e.target.value }))} aria-invalid={errorsByField.has('gapPct')} aria-describedby="gap-help" />
                  <div id="gap-help" className="small muted">Compared with CoinGecko reference prices. Not Jupiter slippage or price impact. Demo default, not advice.</div>
                  {errorsByField.has('gapPct') && <div className="field-error">{errorsByField.get('gapPct')}</div>}
                </div>
                <div>
                  <label htmlFor="slip">Quote slippage sent to Jupiter (bps)</label>
                  <select id="slip" value={settings.slippageBps} onChange={(e) => updateSettings((s) => ({ ...s, slippageBps: Number(e.target.value) }))}>
                    {[0, 10, 30, 50, 100].map((b) => <option key={b} value={b}>{b} bps{b === 50 ? ' (default)' : ''}</option>)}
                  </select>
                  <div className="small muted">Sets how far the quote&apos;s minimum output may sit below its expected output. Changing it needs new quotes.</div>
                </div>
                <h3>Per token</h3>
                {candidates.length === 0 && <p className="small">No supported tokens to sell were found in what could be read.</p>}
                {candidates.map((h) => {
                  const r = settings.rules[h.mint!] ?? DEFAULT_RULE;
                  const id = h.mint!.slice(0, 6);
                  const err = (f: string) => errorsByField.get(`rule.${h.mint}.${f}`);
                  return (
                    <fieldset key={h.mint} className="stack" style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 12, margin: 0 }}>
                      <legend style={{ fontWeight: 700 }}>{h.symbol} <span className="small muted">balance {tok(h.raw, h.decimals, h.symbol)}</span></legend>
                      <label className="check"><input type="checkbox" checked={r.keep} onChange={(e) => setRule(h.mint!, { keep: e.target.checked })} /> Keep all {h.symbol} (do not sell)</label>
                      {!r.keep && (
                        <>
                          <div>
                            <label htmlFor={`k-${id}`}>Minimum to keep ({h.symbol})</label>
                            <input id={`k-${id}`} type="text" inputMode="decimal" value={r.minKeep} onChange={(e) => setRule(h.mint!, { minKeep: e.target.value })} aria-invalid={!!err('minKeep')} />
                            {err('minKeep') && <div className="field-error">{err('minKeep')}</div>}
                          </div>
                          <div>
                            <label htmlFor={`f-${id}`}>Max share to sell (%)</label>
                            <input id={`f-${id}`} type="text" inputMode="decimal" value={r.maxSharePct} onChange={(e) => setRule(h.mint!, { maxSharePct: e.target.value })} aria-invalid={!!err('maxSharePct')} />
                            {err('maxSharePct') && <div className="field-error">{err('maxSharePct')}</div>}
                          </div>
                          <div>
                            <label htmlFor={`a-${id}`}>Max amount to sell ({h.symbol}, optional)</label>
                            <input id={`a-${id}`} type="text" inputMode="decimal" value={r.maxAmount} onChange={(e) => setRule(h.mint!, { maxAmount: e.target.value })} aria-invalid={!!err('maxAmount')} />
                            {err('maxAmount') && <div className="field-error">{err('maxAmount')}</div>}
                          </div>
                        </>
                      )}
                    </fieldset>
                  );
                })}
                <details>
                  <summary>Not sale candidates ({others.length})</summary>
                  <ul className="small">
                    {others.map((h) => <li key={h.mint ?? 'sol'}><strong>{h.symbol}</strong> {tok(h.raw, h.decimals, '')}: {h.reason}</li>)}
                  </ul>
                </details>
                <details>
                  <summary>What was read</summary>
                  <ul className="small">
                    <li>Source: {snap.source}</li>
                    <li>USDC coverage: {snap.coverage.usdc}; all holdings: {snap.coverage.allHoldings}</li>
                    {snap.coverage.notes.map((n, i) => <li key={i}>{n}</li>)}
                    <li>Requests this session: {requestCount}</li>
                  </ul>
                </details>
                <button onClick={() => { cancelRun(); setSnap(null); setQuotes(new Map()); setSelected(null); setRefreshReport(null); }}>Start over</button>
              </section>

              <section className="card stack" aria-labelledby="cmp-h">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <h2 id="cmp-h" style={{ margin: 0 }}>Options</h2>
                  <div className="row">
                    <button className="primary" onClick={compare} disabled={!!busy || !plan || !!parsed?.errors.length || plan.status !== 'needs-usdc'}>Compare options</button>
                    {rows.some((r) => r.failed > 0) && <button onClick={retryFailed} disabled={!!busy}>Retry failed requests</button>}
                  </div>
                </div>
                <p className="small muted"><strong>Each option sells one token independently.</strong> Options are alternatives; they are never added together. Only a few amounts per token are checked (≤ 3), so &quot;no match&quot; means no match among those amounts, not that a sale is impossible. Order: highest reference value first.</p>
                {parsed?.errors.length ? <div className="error" role="alert">Fix {parsed.errors.length} input{parsed.errors.length > 1 ? 's' : ''}: {parsed.errors.map((e) => e.message).join(' ')}</div> : null}
                {plan?.status === 'target-held' && <div className="note">You already hold the target at this observation, so no quotes are requested.</div>}
                {busy && <p role="status" className="small">{busy}</p>}
                {showCompareHint && !busy && <div className="warn small">Your conditions changed. Results for the new conditions are not checked yet — press Compare options.</div>}
                {rows.map((a) => <AssetBlock key={a.mint} a={a} selected={selected} onSelect={setSelected} />)}
              </section>

              <aside className="card stack evidence" aria-labelledby="ev-h">
                <h2 id="ev-h">Selected option</h2>
                {!sel ? <p className="small muted">Select an amount in the options list to see its numbers, times and limits.</p> : (
                  <Evidence a={sel.a} row={sel.row} snap={snap} plan={plan} prices={prices} usdcPrice={usdcPrice} G={parsed?.G ?? null} nowMs={nowMs}
                    onRefresh={() => void refreshSelected()} busy={!!busy} />
                )}
                {refreshReport && <RefreshDiff r={refreshReport} a={rows.find((x) => x.mint === selected?.mint)} />}
              </aside>
            </div>
          </>
        )}
      </main>
      <footer className="foot">
        <div className="wrap stack">
          <div>Price data by <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">CoinGecko</a> (reference prices; on-chain fallback via GeckoTerminal when used). Quotes by Jupiter (quote only). Balances and token attributes by Solana RPC.</div>
          <details>
            <summary>Where requests go</summary>
            <ul>
              <li>Your browser → this CashRun server only. The server calls: Solana RPC (balances, token attributes), CoinGecko API (prices; wallet list when a key is set), Jupiter /swap/v2/order without a wallet (quotes).</li>
              <li>No keys are sent to the browser. Addresses and results are not stored.</li>
            </ul>
          </details>
          <div>Not financial advice. CashRun does not execute, sign or send transactions. Minimum output is the quote&apos;s condition, not a guarantee.</div>
        </div>
      </footer>
    </>
  );
}

const ROW_LABEL: Partial<Record<AssetState, string>> = {
  'meets-quote-conditions': 'Meets conditions', 'does-not-meet': 'Does not meet', 'insufficient-data': 'Not enough data', 'needs-refresh': 'Needs refresh', pending: 'Waiting',
};
function StateBadge({ s, row }: { s: AssetState; row?: boolean }) {
  return <span className={`badge ${STATE_CLASS[s]}`}><span aria-hidden="true">{STATE_ICON[s]}</span>{row ? ROW_LABEL[s] ?? STATE_LABEL[s] : STATE_LABEL[s]}</span>;
}

function AssetBlock({ a, selected, onSelect }: { a: AssetRow; selected: Selected; onSelect: (s: Selected) => void }) {
  return (
    <div className="asset" data-testid={`asset-${a.symbol}`}>
      <div className="asset-head">
        <h3 style={{ margin: 0 }}>{a.symbol} <span className="small muted">{a.name}</span></h3>
        <StateBadge s={a.display} />
      </div>
      <p className="small muted" style={{ marginTop: 4 }}>
        Balance {tok(a.B, a.decimals, a.symbol)} · sell limit {a.qMax === null ? '—' : tok(a.qMax, a.decimals, a.symbol)} · reference value {fmtUsd(a.refValueUsd)}
        {a.reason ? <><br />{a.reason}</> : null}
      </p>
      {a.rows.length > 0 && (
        <div className="tbl">
          <table>
            <caption className="sr">Checked amounts for {a.symbol}</caption>
            <thead><tr><th>Sell</th><th className="num">Expected (Q)</th><th className="num">Minimum (L)</th><th className="num">Gap on L</th><th>Result</th><th><span className="sr">Select</span></th></tr></thead>
            <tbody>
              {a.rows.map((r) => {
                const isSel = selected?.mint === a.mint && selected.amount === r.amount.toString();
                const q = r.result?.ok ? r.result.quote : null;
                const st: AssetState = r.assessment ? r.assessment.overall : r.result && !r.result.ok ? 'insufficient-data' : 'pending';
                return (
                  <tr key={r.key} className={isSel ? 'selected' : ''}>
                    <td data-label="Sell">{tok(r.amount, a.decimals, a.symbol)}</td>
                    <td data-label="Expected (Q)" className="num">{q ? usdc(q.outRaw) : '—'}</td>
                    <td data-label="Minimum (L)" className="num">{q ? usdc(q.minOutRaw) : '—'}</td>
                    <td data-label="Gap on L" className="num">{r.assessment ? pct(r.assessment.gMinimum) : '—'}</td>
                    <td data-label="Result">
                      <StateBadge s={st} row />
                      {r.result && !r.result.ok && <div className="small">{FAILURE_TEXT[r.result.code] ?? r.result.message}</div>}
                      {r.assessment && r.assessment.overall !== 'meets-quote-conditions' && (
                        <div className="small">{[r.assessment.holding, r.assessment.target, r.assessment.price].filter((c) => c.status !== 'pass').map((c) => c.reason).join('. ')}{r.assessment.stale.length ? `. Stale: ${r.assessment.stale.join(', ')}` : ''}</div>
                      )}
                    </td>
                    <td>{r.result && <button className="link" aria-pressed={isSel} onClick={() => onSelect({ mint: a.mint, amount: r.amount.toString() })}>{isSel ? 'Selected' : 'Select'}<span className="sr"> {tok(r.amount, a.decimals, a.symbol)}</span></button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Evidence({ a, row, snap, plan, prices, usdcPrice, G, nowMs, onRefresh, busy }: {
  a: AssetRow; row: AssetRow['rows'][number]; snap: BalanceSnapshot; plan: ReturnType<typeof planComparison> | null; prices: Map<string, ReferencePrice>;
  usdcPrice: ReferencePrice | undefined; G: { toString(): string } | null; nowMs: number; onRefresh: () => void; busy: boolean;
}) {
  const q = row.result?.ok ? row.result.quote : null;
  const pi = prices.get(a.mint);
  const as = row.assessment;
  const left = a.B - row.amount;
  const C = snap.usdcRaw === null ? null : BigInt(snap.usdcRaw);
  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>Sell {tok(row.amount, a.decimals, a.symbol)}</strong>
        {as ? <StateBadge s={as.overall} /> : <StateBadge s="insufficient-data" />}
      </div>
      {as?.overall === 'meets-quote-conditions' && <p className="small">Quote meets your conditions at {time(q?.fetchedAt)}. This is not an executed trade and not a guarantee.</p>}
      {q && C !== null && plan?.R !== null && plan?.R !== undefined && (
        <Chart C={C} Q={BigInt(q.outRaw)} L={BigInt(q.minOutRaw)} T={C + plan.R} />
      )}
      <dl className="kv">
        <dt>Mint</dt><dd className="mono">{a.mint} · <a href={solscanToken(a.mint)} target="_blank" rel="noopener noreferrer">Open mint details</a></dd>
        <dt>Sell / left</dt><dd>{tok(row.amount, a.decimals, a.symbol)} / {tok(left < 0n ? 0n : left, a.decimals, a.symbol)}</dd>
        <dt>Still needed (R)</dt><dd>{usdc(plan?.R ?? null)}</dd>
        <dt>Expected (Q)</dt><dd>{q ? usdc(q.outRaw) : '—'}</dd>
        <dt>Minimum (L)</dt><dd>{q ? usdc(q.minOutRaw) : '—'} {q && plan?.R != null ? `(${BigInt(q.minOutRaw) >= plan.R ? '+' : '−'}${formatRaw(BigInt(q.minOutRaw) >= plan.R ? BigInt(q.minOutRaw) - plan.R : plan.R - BigInt(q.minOutRaw), USDC_DECIMALS)} vs R)` : ''}</dd>
        <dt>Gap on L / on Q</dt><dd>{as ? `${pct(as.gMinimum)} / ${pct(as.gExpected)}` : '—'} (limit {G ? pct(G) : '—'})</dd>
        <dt>Reference prices</dt><dd>{a.symbol} {pi?.usd ? `$${pi.usd}` : 'missing'} · USDC {usdcPrice?.usd ? `$${usdcPrice.usd}` : 'missing'} (CoinGecko, as of {time(pi?.sourceAsOf)}; fetched {time(pi?.fetchedAt)})</dd>
        <dt>Slippage</dt><dd>{q ? `${q.slippageBpsReturned} bps returned (${q.slippageBpsRequested} requested)${q.router === 'jupiterz' ? ' — RFQ quote: minimum equals expected' : ''}` : '—'}</dd>
        <dt>Route</dt><dd>{q ? `${q.router ?? '?'}: ${q.routeLabels.join(' → ') || '—'}` : '—'}</dd>
        <dt>Fee</dt><dd>{q ? `${q.fee.feeBps ?? '?'} bps Jupiter fee, already deducted in Q and L (not deducted again)` : '—'}</dd>
        <dt>SOL costs</dt><dd>Not determined (quote only, no wallet). Not included anywhere.</dd>
        <dt>Price impact</dt><dd>{q?.priceImpact ? `${q.priceImpact.value.toFixed(3)} percentage points (Jupiter)` : '—'}</dd>
        <dt>Quote time</dt><dd>{time(q?.fetchedAt)} · {q ? (freshness('quote', Date.parse(q.fetchedAt), nowMs) === 'stale' ? 'older than 30 s — refresh' : 'within 30 s') : ''}</dd>
        <dt>Balance read</dt><dd>{time(snap.fetchedAt)}{snap.slot ? ` · slot ${snap.slot}` : ''}</dd>
      </dl>
      {as && (
        <dl className="cond">
          {([['Holding', as.holding], ['Target (L ≥ R)', as.target], ['Price gap (L)', as.price]] as const).map(([k, c]) => (
            <div key={k} style={{ display: 'contents' }}><dt>{c.status === 'pass' ? '✓' : c.status === 'fail' ? '✕' : '?'} {k}</dt><dd>{c.reason}</dd></div>
          ))}
        </dl>
      )}
      <details><summary>Limits of this result</summary><ul className="small">{(as?.limits ?? []).map((l) => <li key={l}>{l}</li>)}<li>Reads at different times are not one atomic snapshot.</li></ul></details>
      <div className="row"><button className="primary" onClick={onRefresh} disabled={busy}>Refresh this quote</button></div>
      <p className="small muted">Refresh re-reads your USDC and {a.symbol} balances and the reference price, then re-quotes the same amount if it still fits your limits.</p>
    </div>
  );
}

function RefreshDiff({ r, a }: { r: RefreshReport; a: AssetRow | undefined }) {
  const d = a?.decimals ?? 0; const sym = a?.symbol ?? '';
  const line = (k: string, o: string, n: string) => <tr key={k}><th scope="row">{k}</th><td>{o}</td><td>{n}</td><td>{o === n ? '' : 'changed'}</td></tr>;
  return (
    <div className="stack" data-testid="refresh-diff">
      <h3 style={{ marginTop: 8 }}>After refresh</h3>
      <div className={r.next.state === 'Invalidated' ? 'warn' : 'note'} role="status">{r.outcome}</div>
      <div className="tbl"><table>
        <thead><tr><th>Item</th><th>Before</th><th>After</th><th><span className="sr">Change</span></th></tr></thead>
        <tbody>
          {line('USDC available', usdc(r.old.usdcRaw), usdc(r.next.usdcRaw))}
          {line('Still needed (R)', usdc(r.old.R), usdc(r.next.R))}
          {line(`${sym} balance`, tok(r.old.B, d, sym), tok(r.next.B, d, sym))}
          {line('Sell limit', r.old.qMax ? tok(r.old.qMax, d, sym) : '—', r.next.qMax ? tok(r.next.qMax, d, sym) : '—')}
          {line(`${sym} price`, r.old.priceUsd ? `$${r.old.priceUsd}` : '—', r.next.priceUsd ? `$${r.next.priceUsd}` : '—')}
          {line('Expected (Q)', usdc(r.old.Q), usdc(r.next.Q))}
          {line('Minimum (L)', usdc(r.old.L), usdc(r.next.L))}
          {line('Gap on L', r.old.gMin ?? '—', r.next.gMin ?? '—')}
          {line('Result', r.old.state, r.next.state)}
        </tbody>
      </table></div>
    </div>
  );
}

export { rawToDecimal };
