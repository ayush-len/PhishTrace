import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ApiError, clock, cn, dateTime, narrate, timeAgo, useNow } from "@phishtrace/shared";
import type { AccountDetail } from "@phishtrace/shared";
import { api } from "./session";
import { ReasonModal } from "./Alerts";
import { useLive } from "./live";
import { AlertStatusPill, Empty, FailMeter, RiskBar, StatusPill, toneDot } from "./ui";

function Drawer({ uid, onClose }: { uid: string; onClose: () => void }) {
  const { canLead, quarantine, unquarantine, accounts, alerts } = useLive();
  const [detail, setDetail] = useState<AccountDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [modal, setModal] = useState<"q" | "u" | null>(null);
  const live = accounts.find((a) => a.user_id === uid);
  const liveSig = `${live?.account_status}-${live?.fail_count}-${alerts.length}`;

  const load = useCallback(async () => {
    try { setDetail(await api.get<AccountDetail>(`/api/v1/officer/accounts/${uid}`)); setErr(null); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Network error"); }
  }, [uid]);
  useEffect(() => { void load(); }, [load, liveSig]);

  const a = live ?? detail?.account;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/50" onMouseDown={onClose}>
      <aside onMouseDown={(e) => e.stopPropagation()} className="h-full w-full max-w-lg animate-drawer overflow-y-auto border-l border-ink-700 bg-ink-900 p-6 shadow-2xl" aria-label={`Account ${uid}`}>
        <div className="mb-5 flex items-start justify-between">
          <div><h2 className="text-xl font-bold text-white">{a?.display_name ?? uid}</h2><p className="font-mono text-xs text-slate-400">{uid} · {a?.department}</p></div>
          <button onClick={onClose} aria-label="Close" className="rounded-lg px-2 text-slate-400 hover:bg-ink-700 hover:text-white">✕</button>
        </div>
        {err && <p className="mb-3 rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-300">{err}</p>}
        {a && (
          <>
            <div className="grid grid-cols-2 gap-3">
              {[["Status", <StatusPill key="s" status={a.account_status} />], ["Failures", <FailMeter key="f" count={a.fail_count} />], ["Risk", <RiskBar key="r" value={a.risk_score} />],
                ["Active sessions", <span key="n" className="font-mono">{detail?.active_sessions ?? "-"}</span>], ["Last sign-in", <span key="l" className="text-sm">{dateTime(a.last_login_at)}</span>], ["Quarantined", <span key="q" className="text-sm">{dateTime(a.quarantined_at)}</span>]].map(([k, v]) => (
                <div key={String(k)} className="rounded-lg bg-ink-850 px-3 py-2.5"><p className="h-label mb-1">{k}</p>{v}</div>))}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {a.account_status === "QUARANTINED"
                ? <button className="btn-primary" disabled={!canLead} onClick={() => setModal("u")}>Restore account…</button>
                : <button className="btn-danger" disabled={!canLead} onClick={() => setModal("q")}>Quarantine account…</button>}
              {!canLead && <p className="self-center text-xs text-slate-500">Lead role required to change account state.</p>}
            </div>
          </>)}

        <h3 className="h-label mb-2 mt-7">Alerts</h3>
        {!detail?.alerts.length ? <p className="text-sm text-slate-500">No alerts for this account.</p> :
          <ul className="space-y-2">{detail.alerts.map((x) => (
            <li key={x.alert_id}><Link to={`/alerts?a=${x.alert_id}`} className="flex items-center justify-between rounded-lg bg-ink-850 px-3 py-2 text-sm hover:bg-ink-800">
              <span className="font-mono text-slate-300">{x.alert_id} · {x.kind === "UNLOCK_REQUEST" ? "unlock request" : "brute force"}</span><AlertStatusPill status={x.status} /></Link></li>))}</ul>}

        <h3 className="h-label mb-2 mt-7">Timeline</h3>
        {!detail?.timeline.length ? <p className="text-sm text-slate-500">No events yet.</p> :
          <ol className="relative space-y-3 border-l border-ink-700 pl-4">
            {detail.timeline.map((r, i) => { const n = narrate(r); return (
              <li key={i} className="relative"><span className={cn("absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-ink-900", toneDot[n.tone])} />
                <p className="text-sm text-slate-200">{n.text}</p><p className="font-mono text-[11px] text-slate-500">{clock(r.ts)} · <Link className="hover:text-emerald-300" to={`/audit?corr=${r.corr_id}`}>{r.corr_id}</Link></p></li>); })}
          </ol>}
      </aside>
      {modal === "q" && <ReasonModal title={`Quarantine ${uid}`} verb="Quarantine" tone="danger" onClose={() => setModal(null)} onSubmit={(r) => quarantine(uid, r)} />}
      {modal === "u" && <ReasonModal title={`Restore ${uid}`} verb="Restore account" tone="primary" onClose={() => setModal(null)} onSubmit={(r) => unquarantine(uid, r)} />}
    </div>
  );
}

export default function Accounts() {
  const { accounts } = useLive();
  const [params, setParams] = useSearchParams();
  const now = useNow(5000);
  const sel = params.get("u");
  return (
    <div className="space-y-5">
      <div><h1 className="text-2xl font-bold text-white">Accounts</h1><p className="text-sm text-slate-400">State held in Firestore. Credentials are never shown, only status and counters.</p></div>
      <section className="panel overflow-x-auto">
        {accounts.length === 0 ? <Empty title="No accounts" /> :
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="border-b border-ink-700 text-left">{["Account", "Department", "Status", "Failures", "Risk", "Last sign-in"].map((h) => <th key={h} className="h-label px-4 py-3">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-ink-700/60">
              {accounts.map((a) => (
                <tr key={a.user_id} tabIndex={0} onClick={() => setParams({ u: a.user_id })} onKeyDown={(e) => e.key === "Enter" && setParams({ u: a.user_id })}
                  className="cursor-pointer transition hover:bg-ink-800">
                  <td className="px-4 py-3"><p className="font-semibold text-white">{a.display_name}</p><p className="font-mono text-xs text-slate-500">{a.user_id}</p></td>
                  <td className="px-4 py-3 text-slate-400">{a.department}</td>
                  <td className="px-4 py-3"><StatusPill status={a.account_status} /></td>
                  <td className="px-4 py-3"><FailMeter count={a.fail_count} /></td>
                  <td className="px-4 py-3"><RiskBar value={a.risk_score} /></td>
                  <td className="px-4 py-3 text-slate-400">{timeAgo(a.last_login_at, now)}</td>
                </tr>))}
            </tbody>
          </table>}
      </section>
      {sel && <Drawer uid={sel} onClose={() => setParams({})} />}
    </div>
  );
}
