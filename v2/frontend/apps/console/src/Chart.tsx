import { clock } from "@phishtrace/shared";
import type { Overview } from "@phishtrace/shared";

const COLORS = { success: "#34d399", failed: "#fbbf24", blocked: "#f43f5e" } as const;

export default function Chart({ series }: { series: Overview["series"] }) {
  const W = 720, H = 170, padL = 28, padB = 22, padT = 8;
  const max = Math.max(4, ...series.map((b) => b.success + b.failed + b.blocked));
  const bw = (W - padL) / series.length;
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
  const ticks = [0, Math.ceil(max / 2), max];
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Sign-in activity per minute for the last 30 minutes">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W} y1={y(t)} y2={y(t)} stroke="#1d2940" strokeWidth="1" />
            <text x={padL - 6} y={y(t) + 3} textAnchor="end" fontSize="9" fill="#64748b" fontFamily="JetBrains Mono">{t}</text>
          </g>
        ))}
        {series.map((b, i) => {
          let acc = 0;
          return (
            <g key={b.t}>
              <title>{`${clock(b.t)}  ok ${b.success}  failed ${b.failed}  blocked ${b.blocked}`}</title>
              {(["success", "failed", "blocked"] as const).map((k) => {
                const h = (H - padT - padB) * (b[k] / max);
                const yy = y(acc) - h;
                acc += b[k];
                return h > 0 ? <rect key={k} x={padL + i * bw + 1.5} y={yy} width={bw - 3} height={h} rx="1.5" fill={COLORS[k]} /> : null;
              })}
            </g>
          );
        })}
        <text x={padL} y={H - 6} fontSize="9" fill="#64748b" fontFamily="JetBrains Mono">{clock(series[0].t).slice(0, 5)}</text>
        <text x={W} y={H - 6} textAnchor="end" fontSize="9" fill="#64748b" fontFamily="JetBrains Mono">now</text>
      </svg>
      <div className="mt-2 flex gap-4 text-xs text-slate-400">
        {(["success", "failed", "blocked"] as const).map((k) => (
          <span key={k} className="flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: COLORS[k] }} />
            {k === "success" ? "Signed in" : k === "failed" ? "Failed" : "Blocked"}
          </span>
        ))}
      </div>
    </div>
  );
}
