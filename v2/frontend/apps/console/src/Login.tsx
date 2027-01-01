import { FormEvent, useState } from "react";
import { api } from "./session";
import type { LoginOk } from "@phishtrace/shared";

export default function Login({ notice, onSuccess }: { notice: string | null; onSuccess: (r: LoginOk) => void }) {
  const [id, setId] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await api.raw("POST", "/api/v1/officer/auth/login", { username: id.trim(), password: pw }, false);
      if (r.status === 200) onSuccess(r.body as unknown as LoginOk);
      else if (r.status === 403) setError(`This officer account is locked. Ask a lead to reseed it. Ref ${r.correlationId ?? "n/a"}.`);
      else if (r.status === 401) setError("Invalid officer ID or password.");
      else setError(`Request rejected (ref ${r.correlationId ?? "n/a"}).`);
    } catch { setError("Cannot reach the gateway."); }
    finally { setBusy(false); setPw(""); }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[radial-gradient(60%_50%_at_50%_0%,#0f2a2a_0%,transparent_70%)] px-4">
      <section className="panel w-full max-w-sm p-7 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-600 text-white">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l8 3v6c0 4.5-3.2 7.7-8 9-4.8-1.3-8-4.5-8-9V6z" /></svg>
          </span>
          <div>
            <h1 className="text-lg font-bold text-white">PhishTrace SOC</h1>
            <p className="text-xs text-slate-400">Authorised security officers only</p>
          </div>
        </div>
        {notice && <p role="status" className="mb-4 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-300 ring-1 ring-amber-500/30">{notice}</p>}
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="oid" className="h-label mb-1.5 block">Officer ID</label>
            <input id="oid" className="field font-mono" autoComplete="username" spellCheck={false} value={id} onChange={(e) => setId(e.target.value)} placeholder="officer_lead" />
          </div>
          <div>
            <label htmlFor="opw" className="h-label mb-1.5 block">Password</label>
            <input id="opw" type="password" className="field" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
          </div>
          {error && <p role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-300 ring-1 ring-rose-500/30">{error}</p>}
          <button className="btn-primary w-full" disabled={busy || !id || !pw}>{busy ? "Signing in…" : "Sign in"}</button>
        </form>
        <p className="mt-5 text-xs text-slate-500">Every sign-in attempt is audited. Five consecutive failures lock the officer account and raise a critical alert.</p>
      </section>
    </main>
  );
}
