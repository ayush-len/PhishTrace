import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { clock, cn, narrate } from "@phishtrace/shared";
import type { AuditRecord } from "@phishtrace/shared";
import { api } from "./session";
import { useLive } from "./live";
import { Empty, toneText } from "./ui";

const matches = (r: AuditRecord, f: Record<string, string>) =>
  (!f.event || r.event === f.event) && (!f.outcome || r.outcome.includes(f.outcome.toUpperCase())) &&
  (!f.user || (r.user_id ?? "").includes(f.user)) && (!f.corr || r.corr_id === f.corr);

export default function AuditView() {
  const { feed } = useLive();
  const [params, setParams] = useSearchParams();
  const f = { event: params.get("event") ?? "", outcome: params.get("outcome") ?? "", user: params.get("user") ?? "", corr: params.get("corr") ?? "" };
  const [rows, setRows] = useState<AuditRecord[]>([]);
  const [live, setLive] = useState(true);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (k: string, v: string) => { const p = new URLSearchParams(params); v ? p.set(k, v) : p.delete(k); setParams(p, { replace: true }); };

  const load = useCallback(async () => {
    setBusy(true);
    const q = new URLSearchParams({ limit: "300" });
    if (f.event) q.set("event", f.event);
    if (f.user) q.set("user_id", f.user);
    if (f.corr) q.set("corr_id", f.corr);
    try { setRows((await api.get<{ records: AuditRecord[] }>(`/api/v1/officer/audit?${q}`)).records); } finally { setBusy(false); }
  }, [f.event, f.user, f.corr]);
  useEffect(() => { void load(); }, [load]);

  const merged = useMemo(() => {
    const base = rows.filter((r) => matches(r, f));
    if (!live) return base;
    const seen = new Set(base.map((r) => `${r.ts}${r.corr_id}${r.event}`));
    const extra = feed.filter((r) => matches(r, f) && !seen.has(`${r.ts}${r.corr_id}${r.event}`));
    return [...extra, ...base].sort((a, b) => b.ts.localeCompare(a.ts));
  }, [rows, feed, live, f.event, f.outcome, f.user, f.corr]);

  function exportJsonl() {
    const blob = new Blob([merged.map((r) => JSON.stringify(r)).join("\n") + "\n"], { type: "application/x-ndjson" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "phishtrace-audit.jsonl"; a.click(); URL.revokeObjectURL(a.href);
  }

  const events = ["LOGIN", "LOGOUT", "OFFICER_LOGIN", "ALERT_PUBLISH", "ALERT_RECEIVED", "OFFICER_UNQUARANTINE", "OFFICER_QUARANTINE", "UNLOCK_REQUEST", "REQUEST_VALIDATION", "UNEXPECTED_ERROR"];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold text-white">Audit log</h1><p className="text-sm text-slate-400">Every decision, traceable by correlation ID. Contains no passwords, hashes or tokens.</p></div>
        <div className="flex gap-2">
          <button className={cn("btn-ghost", live && "!border-emerald-500/50 !text-emerald-300")} onClick={() => setLive((v) => !v)}>{live ? "● Live" : "○ Paused"}</button>
          <button className="btn-ghost" onClick={exportJsonl} disabled={!merged.length}>Export JSONL</button>
        </div>
      </div>
      <div className="panel grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <select aria-label="Event" className="field" value={f.event} onChange={(e) => set("event", e.target.value)}><option value="">All events</option>{events.map((x) => <option key={x}>{x}</option>)}</select>
        <input aria-label="Outcome" className="field font-mono" placeholder="outcome contains…" value={f.outcome} onChange={(e) => set("outcome", e.target.value)} />
        <input aria-label="User" className="field font-mono" placeholder="user id contains…" value={f.user} onChange={(e) => set("user", e.target.value)} />
        <input aria-label="Correlation ID" className="field font-mono" placeholder="req-xxxxxx" value={f.corr} onChange={(e) => set("corr", e.target.value.trim())} />
        <button className="btn-ghost" onClick={() => setParams({}, { replace: true })}>Clear filters</button>
      </div>
      <section className="panel overflow-x-auto">
        {merged.length === 0 ? <Empty title={busy ? "Loading…" : "No matching records"} /> :
          <table className="w-full min-w-[820px] text-left font-mono text-xs">
            <thead><tr className="border-b border-ink-700">{["Time", "Correlation", "Event", "Outcome", "Subject", "Summary"].map((h) => <th key={h} className="h-label px-3 py-2.5">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-ink-700/50">
              {merged.slice(0, 300).map((r, i) => { const n = narrate(r); return (
                <Fragment key={`${r.ts}-${i}`}>
                  <tr className="cursor-pointer hover:bg-ink-800" onClick={() => setOpen(open === i ? null : i)}>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-400">{clock(r.ts)}</td>
                    <td className="px-3 py-2 text-sky-300">{r.corr_id}</td>
                    <td className="px-3 py-2 text-slate-300">{r.event}</td>
                    <td className={cn("px-3 py-2 font-semibold", toneText[n.tone])}>{r.outcome}</td>
                    <td className="px-3 py-2 text-slate-400">{r.user_id ?? r.actor ?? "-"}</td>
                    <td className="px-3 py-2 font-sans text-sm text-slate-300">{n.text}</td>
                  </tr>
                  {open === i && <tr key={`d${i}`}><td colSpan={6} className="bg-ink-950 px-4 py-3"><pre className="overflow-x-auto whitespace-pre-wrap break-all text-[11px] text-slate-300">{JSON.stringify(r, null, 2)}</pre></td></tr>}
                </Fragment>); })}
            </tbody>
          </table>}
      </section>
    </div>
  );
}
