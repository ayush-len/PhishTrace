import { useState } from "react";
import { cn } from "@phishtrace/shared";
import { api } from "./session";
import { useLive } from "./live";
import { Pill } from "./ui";

// Synthetic demo credentials. The lab acts as the attacker's browser.
const DEMO_PW: Record<string, string> = {
  synthetic_student_01: "demo_password_123", synthetic_student_02: "safe_password_456",
  synthetic_student_03: "demo_password_789", synthetic_student_04: "demo_password_012", synthetic_student_05: "demo_password_345",
};

interface Hit { id: number; method: string; path: string; sent: string; status: number; ms: number; corr: string | null; body: unknown; note?: string }
let seq = 0;

export default function Lab() {
  const { accounts, canLead, labReset } = useLive();
  const [target, setTarget] = useState("synthetic_student_01");
  const [hits, setHits] = useState<Hit[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [verdict, setVerdict] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(method: string, path: string, body?: unknown, note?: string, mask = true) {
    const r = await api.raw(method, path, body, false);
    const shown = body && mask ? JSON.stringify({ ...(body as object), ...("password" in (body as object) ? { password: "••••••" } : {}) }) : body ? JSON.stringify(body) : "";
    const h: Hit = { id: ++seq, method, path, sent: shown, status: r.status, ms: r.ms, corr: r.correlationId, body: r.body, note };
    setHits((x) => [h, ...x].slice(0, 60)); setSel(h.id);
    return r;
  }
  const login = (u: string, p: string, extra: object = {}, note?: string) => send("POST", "/api/v1/auth/login", { username: u, password: p, ...extra }, note);
  const guard = (fn: () => Promise<void>) => async () => { setRunning(true); setVerdict(null); try { await fn(); } finally { setRunning(false); } };
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const scenarios = [
    { label: "Valid login", tone: "emerald", help: "T01 · correct password, counter resets", run: guard(async () => { await login(target, DEMO_PW[target] ?? "x"); }) },
    { label: "Wrong password", tone: "amber", help: "One generic 401, counter +1", run: guard(async () => { await login(target, "wrong-password-" + Math.random().toString(36).slice(2, 7)); }) },
    { label: "5× brute-force burst", tone: "rose", help: "T02/T03 · fifth failure quarantines and alerts", run: guard(async () => {
      for (let i = 1; i <= 5; i++) { await login(target, `guess-${i}-${Math.random().toString(36).slice(2, 6)}`, {}, `attempt ${i} of 5`); await sleep(450); }
    }) },
    { label: "User enumeration probe", tone: "violet", help: "Known vs unknown user: are the answers identical?", run: guard(async () => {
      const a = await login(target, "definitely-wrong-1", {}, "existing account");
      const b = await login("ghost_user_404", "definitely-wrong-1", {}, "non-existent account");
      const strip = (o: Record<string, unknown>) => JSON.stringify({ ...o, correlation_id: undefined });
      const same = a.status === b.status && strip(a.body) === strip(b.body);
      setVerdict({ ok: same, text: same ? "Identical status and body: the attacker learns nothing about which accounts exist." : "Responses differ: account existence is leaking." });
    }) },
    { label: "Extra-field injection", tone: "sky", help: "Client-supplied success / role fields are refused", run: guard(async () => {
      const a = await login(target, "x", { success: true }, "adds success:true");
      await login(target, "x", { role: "admin" }, "adds role:admin");
      setVerdict({ ok: a.status === 422, text: a.status === 422 ? "422: unknown fields rejected, and only the field names are echoed, never the values." : "The server accepted a field it should have refused." });
    }) },
    { label: "Request unlock", tone: "emerald", help: "Portal user asks the SOC to review", run: guard(async () => { await send("POST", "/api/v1/auth/unlock-request", { username: target, message: "I was locked out after mistyping my password." }); }) },
    { label: "Force server error", tone: "amber", help: "T06 · generic 500, nothing leaks", run: guard(async () => { await send("GET", "/api/v1/lab/crash"); }) },
  ];
  const tones: Record<string, string> = {
    emerald: "border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10", amber: "border-amber-500/40 text-amber-300 hover:bg-amber-500/10",
    rose: "border-rose-500/40 text-rose-300 hover:bg-rose-500/10", violet: "border-violet-500/40 text-violet-300 hover:bg-violet-500/10", sky: "border-sky-500/40 text-sky-300 hover:bg-sky-500/10",
  };
  const cur = hits.find((h) => h.id === sel);
  const acct = accounts.find((a) => a.user_id === target);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold text-white">Attack lab</h1><p className="text-sm text-slate-400">Fires real requests at the public gateway from this browser. Watch the Overview and Alerts react live.</p></div>
        <button className="btn-ghost" disabled={!canLead || running} title={canLead ? "" : "Lead role required"} onClick={() => void labReset().then(() => { setHits([]); setVerdict(null); })}>Reset lab state</button>
      </div>
      <section className="panel p-5">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <label htmlFor="target" className="h-label">Target account</label>
          <select id="target" className="field !w-auto font-mono" value={target} onChange={(e) => setTarget(e.target.value)}>
            {accounts.map((a) => <option key={a.user_id}>{a.user_id}</option>)}
          </select>
          {acct && <><Pill tone={acct.account_status === "ACTIVE" ? "emerald" : "rose"}>{acct.account_status}</Pill><Pill>{acct.fail_count}/5 failures</Pill></>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {scenarios.map((s) => (
            <button key={s.label} disabled={running} onClick={s.run} className={cn("rounded-xl border bg-ink-850 px-4 py-3 text-left transition disabled:opacity-50", tones[s.tone])}>
              <p className="text-sm font-bold">{s.label}</p><p className="mt-0.5 text-xs text-slate-400">{s.help}</p>
            </button>))}
        </div>
        {verdict && <p role="status" className={cn("mt-4 rounded-lg px-3 py-2 text-sm ring-1", verdict.ok ? "bg-emerald-500/10 text-emerald-200 ring-emerald-500/30" : "bg-rose-500/10 text-rose-200 ring-rose-500/30")}>{verdict.ok ? "✓ " : "✗ "}{verdict.text}</p>}
      </section>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.1fr]">
        <section className="panel overflow-hidden">
          <h2 className="h-label border-b border-ink-700 px-4 py-3">Requests sent</h2>
          {hits.length === 0 ? <p className="p-6 text-sm text-slate-500">Nothing sent yet. Pick a scenario above.</p> :
            <ul className="max-h-[420px] divide-y divide-ink-700/60 overflow-y-auto">
              {hits.map((h) => (
                <li key={h.id}><button onClick={() => setSel(h.id)} className={cn("flex w-full items-center gap-3 px-4 py-2.5 text-left font-mono text-xs hover:bg-ink-800", sel === h.id && "bg-ink-800")}>
                  <span className={cn("w-9 rounded px-1 py-0.5 text-center font-bold", h.status < 300 ? "bg-emerald-500/20 text-emerald-300" : h.status < 500 ? "bg-amber-500/20 text-amber-300" : "bg-rose-500/20 text-rose-300")}>{h.status}</span>
                  <span className="text-slate-400">{h.method}</span><span className="min-w-0 flex-1 truncate text-slate-200">{h.path}</span>
                  {h.note && <span className="text-slate-500">{h.note}</span>}<span className="text-slate-600">{h.ms}ms</span>
                </button></li>))}
            </ul>}
        </section>
        <section className="panel p-4">
          <h2 className="h-label mb-3">What the attacker sees</h2>
          {!cur ? <p className="text-sm text-slate-500">Select a request.</p> : (
            <div className="space-y-3 font-mono text-xs">
              <p><span className="text-slate-500">request </span><span className="text-slate-200">{cur.method} {cur.path}</span></p>
              {cur.sent && <p className="break-all"><span className="text-slate-500">body </span><span className="text-slate-300">{cur.sent}</span></p>}
              <p><span className="text-slate-500">correlation </span><span className="text-sky-300">{cur.corr ?? "-"}</span></p>
              <pre className="max-h-64 overflow-auto rounded-lg bg-ink-950 p-3 text-slate-200">{JSON.stringify(cur.body, null, 2)}</pre>
              <p className="font-sans text-xs text-slate-500">Notice what is absent: no failure count, no risk score, no hint about whether the account exists.</p>
            </div>)}
        </section>
      </div>
    </div>
  );
}
