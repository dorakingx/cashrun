// One USDC axis: available now, the selected option's minimum (L) and expected (Q) added on top, and
// the target line. Q and L use different marks; no bands or probabilities.
import { formatRaw, rawToDecimal } from '@/domain/amounts';
import { USDC_DECIMALS } from '@/domain/assets';

export function Chart({ C, Q, L, T }: { C: bigint; Q: bigint; L: bigint; T: bigint }) {
  const max = [T, C + Q].reduce((m, x) => (x > m ? x : m), 1n);
  const W = 560; const H = 120; const x0 = 8; const x1 = W - 8;
  const sx = (v: bigint) => x0 + rawToDecimal(v, 0).div(rawToDecimal(max, 0)).mul(1.08 ** -1).mul(x1 - x0).toNumber();
  const u = (v: bigint) => formatRaw(v, USDC_DECIMALS);
  const reachesWithL = C + L >= T;
  return (
    <figure className="chart" style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby="chart-t chart-d">
        <title id="chart-t">USDC after this option</title>
        <desc id="chart-d">{`Available ${u(C)} USDC. With this sale: at least ${u(C + L)} (minimum) and ${u(C + Q)} expected. Target ${u(T)} USDC. ${reachesWithL ? 'The minimum reaches the target.' : 'The minimum does not reach the target.'}`}</desc>
        <rect x={x0} y={40} width={Math.max(0, sx(C) - x0)} height={28} fill="var(--have)" />
        <rect x={sx(C)} y={40} width={Math.max(0, sx(C + L) - sx(C))} height={28} fill="none" stroke="var(--l)" strokeWidth={2} />
        <line x1={sx(C + Q)} x2={sx(C + Q)} y1={34} y2={74} stroke="var(--q)" strokeWidth={3} strokeDasharray="4 3" />
        <line x1={sx(T)} x2={sx(T)} y1={22} y2={92} stroke="var(--target)" strokeWidth={3} />
        <text x={sx(T)} y={16} textAnchor="middle" fontSize={13} fill="var(--target)">Target {u(T)}</text>
        <text x={x0} y={110} fontSize={12} fill="var(--muted)">0</text>
      </svg>
      <figcaption className="legend">
        <span><svg width="14" height="10" aria-hidden="true"><rect width="14" height="10" fill="var(--have)" /></svg> Available {u(C)}</span>
        <span><svg width="14" height="10" aria-hidden="true"><rect x="1" y="1" width="12" height="8" fill="none" stroke="var(--l)" strokeWidth="2" /></svg> + minimum L → {u(C + L)}</span>
        <span><svg width="14" height="10" aria-hidden="true"><line x1="7" x2="7" y1="0" y2="10" stroke="var(--q)" strokeWidth="3" strokeDasharray="3 2" /></svg> + expected Q → {u(C + Q)}</span>
        <span><svg width="14" height="10" aria-hidden="true"><line x1="7" x2="7" y1="0" y2="10" stroke="var(--target)" strokeWidth="3" /></svg> target</span>
      </figcaption>
    </figure>
  );
}
