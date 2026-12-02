"""V1: independent re-computation (Python decimal, not the app's TypeScript) of the sample decisions.
Reads fixtures/sample/recording.json and the app's decisions (JSON on stdin), prints a comparison table."""
import json, sys
from decimal import Decimal as D, getcontext, ROUND_CEILING, ROUND_FLOOR
getcontext().prec = 60
rec = json.load(open('fixtures/sample/recording.json'))
app = json.load(sys.stdin)
w = rec['wallet']['initial']; prices = {p['mint']: p for p in rec['prices']['initial']}; quotes = rec['quotes']['initial']
USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
T = D(500) * 10**6
C = sum(D(a['raw']) for a in w['accounts'] if a['mint'] == USDC and a['state'] == 'initialized')
R = max(D(0), T - C)
G = D('0.02'); f = D('0.5')
pU = D(str(prices[USDC]['usd']))
rows = []
for a in w['accounts']:
    m = a['mint']
    if m == USDC or a['state'] != 'initialized' or a['program'] != 'spl-token' or m not in prices: continue
    B = D(a['raw']); d = a['decimals']; pI = D(str(prices[m]['usd']))
    qmax = min(B, (B * f).to_integral_value(ROUND_FLOOR))
    qG = ((R / 10**6) * pU / (pI * (1 - G)) * D(10)**d).to_integral_value(ROUND_CEILING)
    qH = ((R / 10**6) * pU / (pI * (1 - G / 2)) * D(10)**d).to_integral_value(ROUND_CEILING)
    amounts = [x for x in [qH, qG, qmax] if 0 < x <= qmax] or [qmax]
    seen = []
    [seen.append(x) for x in amounts if x not in seen]
    for q in seen:
        k = f"{m}|{int(q)}|50"
        r = quotes.get(k)
        if not r or not r['ok']:
            rows.append((m[:4], int(q), 'not recorded', None, None)); continue
        L = D(r['quote']['minOutRaw']); Q = D(r['quote']['outRaw'])
        req = r['quote']['slippageBpsRequested']; ret = r['quote']['slippageBpsReturned']
        if ret < req: L = min(L, (Q * (10000 - req) / 10000).to_integral_value(ROUND_FLOOR))
        g = 1 - (L / 10**6 * pU) / (q / D(10)**d * pI)
        target = L >= R; price = g <= G
        rows.append((m[:4], int(q), 'meets' if target and price else 'does-not-meet', str(g.quantize(D('0.000001'))), k))
mism = 0
print('| mint | amount (raw) | hand: decision | hand: g_min | app: decision | app: g_min | match |')
print('|---|---|---|---|---|---|---|')
for (mint, q, dec, g, k) in rows:
    a = app.get(k) if k else None
    ad = a['overall'] if a else '—'; ag = a['gMinimum'] if a else '—'
    adn = 'meets' if ad == 'meets-quote-conditions' else ad
    ok = a is not None and adn == dec and abs(D(ag) - D(g)) < D('0.000001')
    mism += 0 if ok else 1
    print(f'| {mint}… | {q} | {dec} | {g} | {adn} | {D(ag).quantize(D("0.000001")) if a else "—"} | {"yes" if ok else "NO"} |')
print(f'\nR = {R/10**6} USDC, C = {C/10**6} USDC, p_USDC = {pU}; rows = {len(rows)}; mismatches = {mism}')
