import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { cn, dateTime, timeAgo, useNow } from "@phishtrace/shared";
import type { Alert, AlertStatus } from "@phishtrace/shared";
import { useLive } from "./live";
import { AlertStatusPill, Empty, Modal, SeverityPill } from "./ui";

const FILTERS: (AlertStatus | "ALL")[] = ["OPEN", "ACKNOWLEDGED", "RESOLVED", "ALL"];

export function ReasonModal({ title, verb, tone, onSubmit, onClose }: {
  title: string; verb: string; tone: "danger" | "primary"; onSubmit: (reason: string) => Promise<boolean>; onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); if (await onSubmit(reason.trim())) onClose(); else setBusy(false); }} className="space-y-3">
        <label htmlFor="reason" className="h-label block">Reason (recorded in the audit log)</label>
        <textarea id="reason" autoFocus className="field min-h-[90px]" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Identity verified with student services by phone" />
        <p className="text-xs text-slate-500">At least 5 characters. Your officer ID is attached automatically.</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className={tone === "danger" ? "btn-danger" : "btn-primary"} disabled={busy || reason.trim().length < 5}>{verb}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Alerts() {
  const { alerts, accounts, canLead, acknowledge, resolve, unquarantine, freshAlerts } = useLive();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<AlertStatus | "ALL">("OPEN");
  const [selId, setSelId] = useState<string | null>(params.get("a"));
  const [modal, setModal] = useState<"restore" | "resolve" | null>(null);
  const [note, setNote] = useState("");
  const now = useNow(5000);

  const rows = alerts.filter((a) => filter === "ALL" || a.status === filter);
  const sel: Alert | undefined = alerts.find((a) => a.alert_id === selId) ?? rows[0];
  useEffect(() => { if (!selId && rows[0]) setSelId(rows[0].alert_id); }, [selId, rows]);   // pin the selection so acting on it never swaps the detail pane
  useEffect(() => { if (selId) setParams({ a: selId }, { replace: true }); }, [selId, setParams]);
  const acct = sel ? accounts.find((x) => x.user_id === sel.user_id) : undefined;

  return (
    <div className="space-y-5">
      <div><h1 className="text-2xl font-bold text-white">Alerts</h1><p className="text-sm text-slate-400">Delivered through Pub/Sub. Acknowledge to take ownership; leads can resolve and restore accounts.</p></div>
      <div className="flex gap-2" role="tablist">
        {FILTERS.map((f) => {
          const n = f === "ALL" ? alerts.length : alerts.filter((a) => a.status === f).length;
          return <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
            className={cn("rounded-lg px-3 py-1.5 text-sm font-semibold", filter === f ? "bg-emerald-500/15 text-emerald-300" : "bg-ink-800 text-slate-400 hover:text-slate-200")}>
            {f === "ALL" ? "All" : f[0] + f.slice(1).toLowerCase()} <span className="ml-1 font-mono text-xs opacity-70">{n}</span></button>;
        })}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <section className="panel overflow-hidden">
          {rows.length === 0 ? <Empty title="Nothing here" hint={filter === "OPEN" ? "No open alerts. Run the 5x brute-force burst in the Attack lab to create one." : undefined} /> :
            <ul className="divide-y divide-ink-700/60">
              {rows.map((a) => (
                <li key={a.alert_id}>
                  <button onClick={() => setSelId(a.alert_id)} className={cn("flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-ink-800", sel?.alert_id === a.alert_id && "bg-ink-800", freshAlerts.has(a.alert_id) && "animate-flash")}>
                    <SeverityPill severity={a.severity} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-white">{a.kind === "UNLOCK_REQUEST" ? "Unlock request" : a.rule.replaceAll("_", " ").toLowerCase()}</p>
                      <p className="truncate font-mono text-xs text-slate-400">{a.user_id} · {a.alert_id}</p>
                    </div>
                    <div className="text-right"><AlertStatusPill status={a.status} /><p className="mt-1 text-[11px] text-slate-500">{timeAgo(a.created_at, now)}</p></div>
                  </button>
                </li>))}
            </ul>}
        </section>

        <section className="panel p-5">
          {!sel ? <Empty title="Select an alert" /> : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2"><SeverityPill severity={sel.severity} /><AlertStatusPill status={sel.status} /><span className="font-mono text-xs text-slate-500">{sel.alert_id}</span></div>
              <h2 className="text-lg font-bold text-white">{sel.kind === "UNLOCK_REQUEST" ? `${sel.user_id} asked to be unlocked` : `${sel.subject_type === "officer" ? "Officer" : "Account"} ${sel.user_id} quarantined`}</h2>
              {sel.message && <blockquote className="rounded-lg border-l-2 border-sky-400 bg-ink-850 px-3 py-2 text-sm text-slate-300">“{sel.message}”</blockquote>}
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {[["Rule", sel.rule], ["Action", sel.action], ["Failed attempts", String(sel.failed_attempts)], ["Risk score", String(sel.risk_score)], ["Raised", dateTime(sel.created_at)], ["Received", dateTime(sel.received_at)]].map(([k, v]) => (
                  <div key={k} className="rounded-lg bg-ink-850 px-3 py-2"><dt className="h-label">{k}</dt><dd className="mt-0.5 break-words font-mono text-slate-200">{v || "-"}</dd></div>))}
              </dl>
              <p className="text-sm text-slate-400">Trace: <Link className="font-mono text-emerald-300 hover:underline" to={`/audit?corr=${sel.corr_id}`}>{sel.corr_id}</Link>
                {sel.subject_type === "user" && <> · <Link className="text-emerald-300 hover:underline" to={`/accounts?u=${sel.user_id}`}>Open account</Link></>}</p>
              {sel.acknowledged_by && <p className="text-sm text-slate-400">Acknowledged by <span className="font-mono text-slate-200">{sel.acknowledged_by}</span></p>}
              {sel.resolution && <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200 ring-1 ring-emerald-500/30">{sel.resolution} <span className="font-mono text-xs opacity-70">({sel.resolved_by})</span></p>}

              {sel.status !== "RESOLVED" && (
                <div className="flex flex-wrap gap-2 border-t border-ink-700 pt-4">
                  {sel.status === "OPEN" && <button className="btn-ghost" onClick={() => void acknowledge(sel.alert_id)}>Acknowledge</button>}
                  {sel.subject_type === "user" && acct?.account_status === "QUARANTINED" &&
                    <button className="btn-primary" disabled={!canLead} title={canLead ? "" : "Lead role required"} onClick={() => setModal("restore")}>Restore account…</button>}
                  <button className="btn-ghost" disabled={!canLead} title={canLead ? "" : "Lead role required"} onClick={() => { setNote(""); setModal("resolve"); }}>Resolve…</button>
                  {!canLead && <p className="w-full text-xs text-slate-500">Analysts can acknowledge alerts. Restoring accounts and resolving needs the lead role.</p>}
                </div>)}
            </div>)}
        </section>
      </div>

      {modal === "restore" && sel && <ReasonModal title={`Restore ${sel.user_id}`} verb="Restore account" tone="primary" onClose={() => setModal(null)} onSubmit={(r) => unquarantine(sel.user_id, r)} />}
      {modal === "resolve" && sel && (
        <Modal title="Resolve alert" onClose={() => setModal(null)}>
          <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); await resolve(sel.alert_id, note); setModal(null); }}>
            <label htmlFor="note" className="h-label block">Resolution note</label>
            <input id="note" autoFocus className="field" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. False positive, student mistyped" />
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setModal(null)}>Cancel</button><button className="btn-primary">Resolve</button></div>
          </form>
        </Modal>)}
    </div>
  );
}
