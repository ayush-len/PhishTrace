import { useEffect, type ReactNode } from "react";
import { cn } from "@phishtrace/shared";
import type { AlertStatus, Severity } from "@phishtrace/shared";

export function Pill({ children, tone = "slate", className }: {
  children: ReactNode; tone?: "slate" | "emerald" | "amber" | "rose" | "sky" | "violet"; className?: string;
}) {
  const tones = {
    slate: "bg-slate-500/15 text-slate-300 ring-slate-500/30",
    emerald: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
    amber: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
    rose: "bg-rose-500/15 text-rose-300 ring-rose-500/30",
    sky: "bg-sky-500/15 text-sky-300 ring-sky-500/30",
    violet: "bg-violet-500/15 text-violet-300 ring-violet-500/30",
  };
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ring-1 ring-inset", tones[tone], className)}>
      {children}
    </span>
  );
}

export const StatusPill = ({ status }: { status: string }) => (
  <Pill tone={status === "ACTIVE" ? "emerald" : "rose"}>{status}</Pill>
);

export const SeverityPill = ({ severity }: { severity: Severity }) => (
  <Pill tone={severity === "CRITICAL" ? "rose" : severity === "HIGH" ? "amber" : "sky"}>{severity}</Pill>
);

export const AlertStatusPill = ({ status }: { status: AlertStatus }) => (
  <Pill tone={status === "OPEN" ? "rose" : status === "ACKNOWLEDGED" ? "amber" : "emerald"}>{status}</Pill>
);

export function FailMeter({ count, max = 5 }: { count: number; max?: number }) {
  return (
    <div className="flex items-center gap-1" role="img" aria-label={`${count} of ${max} failures`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={cn("h-2 w-4 rounded-sm", i < count ? (count >= max ? "bg-rose-500" : "bg-amber-400") : "bg-ink-700")} />
      ))}
      <span className="ml-1.5 font-mono text-xs text-slate-400">{count}/{max}</span>
    </div>
  );
}

export function RiskBar({ value }: { value: number }) {
  const color = value >= 80 ? "bg-rose-500" : value >= 40 ? "bg-amber-400" : "bg-emerald-500";
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-ink-700">
        <div className={cn("h-full rounded-full transition-all", color)} style={{ width: `${Math.min(100, value)}%` }} />
      </div>
      <span className="w-7 font-mono text-xs text-slate-400">{value}</span>
    </div>
  );
}

export function Kpi({ label, value, tone = "text-white", hint }: { label: string; value: ReactNode; tone?: string; hint?: string }) {
  return (
    <div className="panel p-4">
      <p className="h-label">{label}</p>
      <p className={cn("mt-1.5 font-mono text-3xl font-semibold tabular-nums", tone)}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}
        className={cn("panel max-h-[90vh] w-full animate-slideIn overflow-auto p-5 shadow-2xl", wide ? "max-w-2xl" : "max-w-md")}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="text-lg font-bold text-white">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-lg px-2 text-slate-400 hover:bg-ink-700 hover:text-white">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="grid place-items-center px-6 py-14 text-center">
      <p className="font-semibold text-slate-300">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-sm text-slate-500">{hint}</p>}
    </div>
  );
}

export const toneText: Record<string, string> = {
  ok: "text-emerald-400", info: "text-sky-400", warn: "text-amber-400", danger: "text-rose-400", muted: "text-slate-500",
};
export const toneDot: Record<string, string> = {
  ok: "bg-emerald-400", info: "bg-sky-400", warn: "bg-amber-400", danger: "bg-rose-500", muted: "bg-slate-600",
};
