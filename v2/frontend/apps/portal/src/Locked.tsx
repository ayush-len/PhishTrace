import { FormEvent, useState } from "react";
import { api } from "./session";
import { Footer, Header, Spinner } from "./components";

interface Props {
  username: string;
  correlationId: string | null;
  reason: "locked" | "revoked";
  onBack: () => void;
}

export default function Locked({ username, correlationId, reason, onBack }: Props) {
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setState("sending");
    try {
      const r = await api.raw("POST", "/api/v1/auth/unlock-request", { username, message }, false);
      setState(r.status === 202 ? "sent" : "error");
    } catch {
      setState("error");
    }
  }

  return (
    <>
      <Header />
      <main className="mx-auto max-w-xl px-5 py-14">
        <section className="card animate-rise overflow-hidden">
          <div className="bg-rose-600 px-6 py-5 text-white">
            <p className="text-xs font-semibold uppercase tracking-wider text-rose-100">Account protected</p>
            <h1 className="mt-1 text-xl font-bold">
              {reason === "locked" ? "This account has been locked" : "Your account was locked"}
            </h1>
          </div>
          <div className="space-y-5 p-6">
            <p className="text-sm text-slate-600">
              {reason === "locked"
                ? "There were too many failed sign-in attempts, so we locked the account to keep it safe. Even the correct password will not work until the security team restores access."
                : "Our security system locked your account while you were signed in, and your session was ended. Nothing was changed on your account."}
            </p>
            {correlationId && (
              <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 ring-1 ring-slate-200">
                Reference for the security desk: <span className="font-mono font-semibold text-slate-900">{correlationId}</span>
              </p>
            )}

            {state === "sent" ? (
              <p role="status" className="rounded-xl bg-emerald-50 px-3.5 py-3 text-sm text-emerald-800 ring-1 ring-emerald-200">
                Thank you. If this account is locked, the security team has been notified and will contact you.
              </p>
            ) : (
              <form onSubmit={submit} className="space-y-3">
                <label className="label" htmlFor="msg">Ask the security team to review (optional)</label>
                <textarea id="msg" className="field min-h-[88px]" maxLength={280} value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Tell them what happened, e.g. you forgot your password." />
                {state === "error" && <p role="alert" className="text-sm text-rose-700">Could not send the request. Try again shortly.</p>}
                <button className="btn-primary" disabled={state === "sending" || !username}>
                  {state === "sending" ? <Spinner /> : null} Request an unlock
                </button>
              </form>
            )}
            <button className="btn-quiet" onClick={onBack}>Back to sign in</button>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
