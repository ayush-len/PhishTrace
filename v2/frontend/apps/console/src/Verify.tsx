import { useState } from "react";
import { ApiError, cn, dateTime } from "@phishtrace/shared";
import type { VerifyResult } from "@phishtrace/shared";
import { api } from "./session";
import { useLive } from "./live";

export default function Verify() {
  const { canLead } = useLive();
  const [res, setRes] = useState<VerifyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function run() {
    setBusy(true); setErr(null);
    try { setRes(await api.post<VerifyResult>("/api/v1/officer/lab/verify")); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Network error"); }
    finally { setBusy(false); }
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold text-white">Verification matrix</h1>
          <p className="max-w-2xl text-sm text-slate-400">Runs the T01 to T08 checks against this running gateway, twice, using throw-away accounts. Evidence stays in the audit log.</p></div>
        <button className="btn-primary" disabled={busy || !canLead} title={canLead ? "" : "Lead role required"} onClick={run}>{busy ? "Running both passes…" : res ? "Run again" : "Run verification"}</button>
      </div>
      {err && <p role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-300 ring-1 ring-rose-500/30">{err}</p>}
      {res && (
        <section className="panel overflow-hidden">
          <div className={cn("flex items-center justify-between px-5 py-4", res.passed === res.total ? "bg-emerald-500/10" : "bg-rose-500/10")}>
            <p className={cn("font-mono text-2xl font-bold", res.passed === res.total ? "text-emerald-300" : "text-rose-300")}>{res.passed}/{res.total} passed</p>
            <p className="text-xs text-slate-400">{res.runs} runs · {dateTime(res.ran_at)}</p>
          </div>
          <ul className="divide-y divide-ink-700/60">
            {res.results.map((t) => (
              <li key={t.id} className="flex gap-4 px-5 py-3.5">
                <span className={cn("mt-0.5 grid h-6 w-12 shrink-0 place-items-center rounded-md font-mono text-[11px] font-bold", t.passed ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300")}>{t.passed ? "PASS" : "FAIL"}</span>
                <div className="min-w-0"><p className="text-sm font-semibold text-white"><span className="font-mono text-slate-500">{t.id}</span> {t.name}</p>
                  <p className="text-sm text-slate-400">{t.description}</p><p className="mt-1 break-words font-mono text-xs text-slate-500">{t.detail}</p></div>
              </li>))}
          </ul>
        </section>)}
      {!res && !busy && <p className="panel p-6 text-sm text-slate-400">No run yet. Scope: runtime behaviour of this API. Source-code and git-history secret scans are part of the repository's CI checks, not this panel.</p>}
    </div>
  );
}
