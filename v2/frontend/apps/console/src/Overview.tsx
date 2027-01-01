import { Link } from "react-router-dom";
import { clock, narrate } from "@phishtrace/shared";
import Chart from "./Chart";
import { useLive } from "./live";
import { Empty, Kpi, Pill, SeverityPill, toneDot } from "./ui";
import { cn } from "@phishtrace/shared";

export function FeedList({ limit = 40 }: { limit?: number }) {
  const { feed } = useLive();
  if (!feed.length) return <Empty title="No telemetry yet" hint="Sign in or attack an account from the portal or the Attack lab and events appear here instantly." />;
  return (
    <ul className="divide-y divide-ink-700/60">
      {feed.slice(0, limit).map((r, i) => {
        const n = narrate(r);
        return (
          <li key={`${r.ts}-${r.corr_id}-${i}`} className={cn("flex gap-3 px-1 py-2.5", i === 0 && "animate-slideIn")}>
            <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", toneDot[n.tone])} />
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm text-slate-200">{n.text}</p>
              <p className="mt-0.5 font-mono text-[11px] text-slate-500">{clock(r.ts)} · <Link className="hover:text-emerald-300" to={`/audit?corr=${r.corr_id}`}>{r.corr_id}</Link></p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export default function Overview() {
  const { overview: o, alerts } = useLive();
  const open = alerts.filter((a) => a.status === "OPEN");
  if (!o) return <p className="text-slate-400">Loading telemetry…</p>;
  const m = o.metrics;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><h1 className="text-2xl font-bold text-white">Overview</h1><p className="text-sm text-slate-400">Live view of sign-in activity and containment.</p></div>
        <Pill tone="emerald">{o.pipeline.password_hash}</Pill>
      </div>

      {open.length > 0 && (
        <Link to="/alerts" className="flex items-center justify-between gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 hover:bg-rose-500/15">
          <div className="flex items-center gap-3">
            <span className="h-2.5 w-2.5 animate-ping rounded-full bg-rose-400" />
            <p className="text-sm font-semibold text-rose-200">{open.length} open {open.length === 1 ? "alert needs" : "alerts need"} review</p>
          </div>
          <div className="flex items-center gap-2">{open.slice(0, 3).map((a) => <SeverityPill key={a.alert_id} severity={a.severity} />)}<span className="text-xs text-rose-300">Review →</span></div>
        </Link>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Kpi label="Accounts" value={m.total_users} />
        <Kpi label="Active" value={m.active_users} tone="text-emerald-400" />
        <Kpi label="Quarantined" value={m.quarantined_users} tone={m.quarantined_users ? "text-rose-400" : "text-slate-300"} />
        <Kpi label="Open alerts" value={m.open_alerts} tone={m.open_alerts ? "text-rose-400" : "text-slate-300"} />
        <Kpi label="Failed 15 min" value={m.failed_logins_15m} tone="text-amber-400" />
        <Kpi label="Sign-ins 15 min" value={m.successful_logins_15m} tone="text-emerald-400" />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <div className="space-y-5">
          <section className="panel p-5"><h2 className="h-label mb-3">Sign-in activity, last 30 minutes</h2><Chart series={o.series} /></section>
          <div className="grid gap-5 md:grid-cols-3">
            <section className="panel p-5">
              <h2 className="h-label mb-3">Top failing sources (1 h)</h2>
              {o.top_source_ips.length === 0 ? <p className="text-sm text-slate-500">None</p> :
                <ul className="space-y-2">{o.top_source_ips.map((x) => <li key={x.ip} className="flex justify-between font-mono text-sm"><span>{x.ip}</span><span className="text-amber-400">{x.failures}</span></li>)}</ul>}
            </section>
            <section className="panel p-5">
              <h2 className="h-label mb-3">Most targeted (1 h)</h2>
              {o.top_targeted_accounts.length === 0 ? <p className="text-sm text-slate-500">None</p> :
                <ul className="space-y-2">{o.top_targeted_accounts.map((x) => <li key={x.user_id} className="flex justify-between font-mono text-sm"><Link className="truncate hover:text-emerald-300" to={`/accounts?u=${x.user_id}`}>{x.user_id}</Link><span className="text-amber-400">{x.failures}</span></li>)}</ul>}
            </section>
            <section className="panel p-5">
              <h2 className="h-label mb-3">Pipeline health</h2>
              <ul className="space-y-2 text-sm">
                {[["Store", o.pipeline.store.backend, o.pipeline.store.healthy], ["Alert bus", o.pipeline.alert_bus.backend, o.pipeline.alert_bus.healthy]].map(([k, v, ok]) => (
                  <li key={String(k)} className="flex items-center justify-between"><span className="text-slate-400">{k}</span><span className="flex items-center gap-2 font-mono"><i className={cn("h-2 w-2 rounded-full", ok ? "bg-emerald-400" : "bg-rose-500")} />{String(v)}</span></li>))}
                <li className="flex justify-between"><span className="text-slate-400">Console streams</span><span className="font-mono">{o.pipeline.stream_clients}</span></li>
                <li className="flex justify-between"><span className="text-slate-400">Lockout at</span><span className="font-mono">{o.pipeline.lockout_threshold} fails</span></li>
              </ul>
            </section>
          </div>
        </div>
        <section className="panel flex max-h-[640px] flex-col p-5">
          <div className="mb-2 flex items-center justify-between"><h2 className="h-label">Live telemetry</h2><Link to="/audit" className="text-xs text-slate-400 hover:text-emerald-300">Open audit log →</Link></div>
          <div className="-mr-2 flex-1 overflow-y-auto pr-2"><FeedList /></div>
        </section>
      </div>
    </div>
  );
}
