import { FormEvent, useState } from "react";
import { api } from "./session";
import { Footer, Header, Shield, Spinner } from "./components";
import type { LoginOk } from "@phishtrace/shared";

const SHOW_HINTS = import.meta.env.VITE_DEMO_HINTS !== "false";
const DEMO = [
  ["synthetic_student_01", "demo_password_123"],
  ["synthetic_student_02", "safe_password_456"],
  ["synthetic_student_03", "demo_password_789"],
];

export interface LoginProps {
  notice?: string | null;
  onSuccess: (r: LoginOk) => void;
  onLocked: (username: string, correlationId: string | null) => void;
}

export default function Login({ notice, onSuccess, onLocked }: LoginProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.raw("POST", "/api/v1/auth/login", { username: username.trim(), password }, false);
      if (r.status === 200) onSuccess(r.body as unknown as LoginOk);
      else if (r.status === 403) onLocked(username.trim(), r.correlationId);
      else if (r.status === 401) setError("Invalid username or password.");
      else if (r.status === 422) setError("Please check what you typed and try again.");
      else setError(`Something went wrong (reference ${r.correlationId ?? "n/a"}).`);
    } catch {
      setError("We could not reach the portal. Check your connection.");
    } finally {
      setBusy(false);
      setPassword("");
    }
  }

  return (
    <>
      <Header />
      <main className="mx-auto grid max-w-5xl gap-10 px-5 py-12 md:grid-cols-[1.1fr_1fr] md:py-20">
        <section className="animate-rise self-center">
          <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
            <Shield className="h-4 w-4" /> Protected sign-in
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 md:text-4xl">
            Your timetable, grades and library, in one place.
          </h1>
          <p className="mt-4 max-w-md text-slate-600">
            Sign in with your student ID. For your safety, repeated failed attempts lock the account
            and alert the security team automatically.
          </p>
        </section>

        <section className="card animate-rise p-6 md:p-8" style={{ animationDelay: ".08s" }}>
          <h2 className="text-lg font-bold text-slate-900">Sign in</h2>
          <p className="mb-5 text-sm text-slate-500">Use your university username and password.</p>

          {notice && (
            <p role="status" className="mb-4 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800 ring-1 ring-amber-200">
              {notice}
            </p>
          )}

          <form onSubmit={submit} className="space-y-4" noValidate>
            <div>
              <label className="label" htmlFor="username">Username</label>
              <input id="username" className="field" autoComplete="username" autoCapitalize="none"
                spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} required
                placeholder="e.g. synthetic_student_01" />
            </div>
            <div>
              <label className="label" htmlFor="password">Password</label>
              <div className="relative">
                <input id="password" className="field pr-16" type={show ? "text" : "password"}
                  autoComplete="current-password" value={password}
                  onChange={(e) => setPassword(e.target.value)} required />
                <button type="button" onClick={() => setShow((s) => !s)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100">
                  {show ? "Hide" : "Show"}
                </button>
              </div>
            </div>
            {error && (
              <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 ring-1 ring-rose-200">
                {error}
              </p>
            )}
            <button className="btn-primary w-full" disabled={busy || !username || !password}>
              {busy ? <Spinner /> : null} Sign in
            </button>
          </form>

          {SHOW_HINTS && (
            <details className="mt-6 rounded-xl border border-dashed border-slate-300 px-3.5 py-2.5 text-xs text-slate-500">
              <summary className="cursor-pointer font-semibold text-slate-600">Lab only: synthetic demo accounts</summary>
              <ul className="mt-2 space-y-1.5">
                {DEMO.map(([u, p]) => (
                  <li key={u}>
                    <button type="button" className="rounded-lg bg-slate-100 px-2 py-1 font-mono hover:bg-brand-50"
                      onClick={() => { setUsername(u); setPassword(p); }}>
                      {u}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      </main>
      <Footer />
    </>
  );
}
