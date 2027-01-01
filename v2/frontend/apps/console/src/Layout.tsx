import { useMemo } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { cn, mmss, useNow } from "@phishtrace/shared";
import { Pill, toneDot } from "./ui";
import { useLive } from "./live";
import { api } from "./session";

const connTone = { live: "bg-emerald-400", connecting: "bg-amber-400", offline: "bg-rose-500" } as const;
const connText = { live: "LIVE", connecting: "CONNECTING", offline: "OFFLINE" } as const;

export default function Layout({ onSignOut }: { onSignOut: () => void }) {
  const { me, conn, alerts, toasts, dismiss } = useLive();
  const now = useNow(1000);
  const open = alerts.filter((a) => a.status === "OPEN").length;
  const left = (new Date(me.session.expires_at).getTime() - now) / 1000;

  const nav = useMemo(() => [
    { to: "/", label: "Overview", icon: "▦", end: true },
    { to: "/alerts", label: "Alerts", icon: "⚑", badge: open },
    { to: "/accounts", label: "Accounts", icon: "☰" },
    { to: "/audit", label: "Audit log", icon: "≣" },
    ...(me.features.lab ? [{ to: "/lab", label: "Attack lab", icon: "⚡" }, { to: "/verify", label: "Verification", icon: "✓" }] : []),
  ], [open, me.features.lab]);

  async function signOut() {
    try { await api.post("/api/v1/officer/auth/logout"); } catch { /* local sign-out regardless */ }
    onSignOut();
  }

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-ink-700/80 bg-ink-900 p-4 md:flex">
        <div className="mb-6 flex items-center gap-2.5 px-2">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-600 text-white">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l8 3v6c0 4.5-3.2 7.7-8 9-4.8-1.3-8-4.5-8-9V6z" /></svg>
          </span>
          <div className="leading-tight"><p className="text-sm font-bold text-white">PhishTrace</p><p className="text-[11px] text-slate-400">SOC Console</p></div>
        </div>
        <nav className="flex flex-1 flex-col gap-1" aria-label="Main">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}
              className={({ isActive }) => cn("flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition",
                isActive ? "bg-emerald-500/15 text-emerald-300" : "text-slate-400 hover:bg-ink-800 hover:text-slate-200")}>
              <span className="w-4 text-center font-mono">{n.icon}</span>
              <span className="flex-1">{n.label}</span>
              {n.badge ? <span className="rounded-full bg-rose-500 px-1.5 font-mono text-[11px] font-bold text-white">{n.badge}</span> : null}
            </NavLink>
          ))}
        </nav>
        <div className="mt-4 rounded-xl border border-ink-700 bg-ink-850 p-3 text-xs">
          <p className="flex items-center gap-2 font-mono font-semibold text-slate-200">
            <span className={cn("h-2 w-2 rounded-full", connTone[conn], conn === "live" && "animate-pulse")} />{connText[conn]}
          </p>
          <p className="mt-1 text-slate-500">Server-sent event stream</p>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-ink-700/80 bg-ink-950/85 px-5 py-3 backdrop-blur">
          <nav className="flex gap-1 overflow-x-auto md:hidden" aria-label="Mobile">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cn("rounded-lg px-2.5 py-1.5 text-xs font-semibold", isActive ? "bg-emerald-500/15 text-emerald-300" : "text-slate-400")}>{n.label}</NavLink>
            ))}
          </nav>
          <p className="hidden text-sm text-slate-400 md:block">Trusted telemetry: Firestore state and Pub/Sub alerts</p>
          <div className="flex items-center gap-3">
            <Pill tone={me.officer.role === "lead" ? "violet" : "sky"}>{me.officer.role.toUpperCase()}</Pill>
            <div className="hidden text-right leading-tight sm:block">
              <p className="text-sm font-semibold text-white">{me.officer.display_name}</p>
              <p className="font-mono text-[11px] text-slate-500">session {mmss(left)}</p>
            </div>
            <button className="btn-ghost !py-1.5" onClick={signOut}>Sign out</button>
          </div>
        </header>
        <main className="flex-1 p-5 lg:p-7"><Outlet /></main>
      </div>

      <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex w-80 flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="panel pointer-events-auto animate-slideIn p-3.5 shadow-2xl">
            <div className="flex items-start gap-2.5">
              <span className={cn("mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full", toneDot[t.tone === "danger" ? "danger" : t.tone === "ok" ? "ok" : "info"])} />
              <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-white">{t.title}</p>{t.body && <p className="mt-0.5 break-words text-xs text-slate-400">{t.body}</p>}</div>
              <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="text-slate-500 hover:text-white">✕</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
