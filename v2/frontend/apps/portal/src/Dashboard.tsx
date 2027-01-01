import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, dateTime, mmss, timeAgo, useInterval, useNow } from "@phishtrace/shared";
import type { ActivityItem, MeResponse } from "@phishtrace/shared";
import { api, type StoredSession } from "./session";
import { Footer, Header, Shield } from "./components";

interface Props {
  session: StoredSession;
  onSignOut: () => void;
  onEnded: (reason: "revoked" | "expired", correlationId: string | null) => void;
}

type Tone = "ok" | "warn" | "danger" | "info";

function describe(a: ActivityItem): { text: string; tone: Tone } {
  switch (`${a.event}:${a.outcome}`) {
    case "LOGIN:SUCCESS": return { text: "Signed in", tone: "ok" };
    case "LOGIN:FAIL_AUTH": return { text: "Failed sign-in attempt", tone: "warn" };
    case "LOGIN:QUARANTINED": return { text: "Account locked after repeated failed attempts", tone: "danger" };
    case "LOGIN:DENY_QUARANTINED": return { text: "Sign-in blocked because the account was locked", tone: "danger" };
    case "OFFICER_QUARANTINE:QUARANTINED": return { text: "Account locked by the security team", tone: "danger" };
    case "OFFICER_UNQUARANTINE:RESTORED": return { text: "Access restored by the security team", tone: "info" };
    case "UNLOCK_REQUEST:CREATED": return { text: "Unlock request sent to the security team", tone: "info" };
    default: return { text: `${a.event.toLowerCase()} ${a.outcome.toLowerCase()}`.replaceAll("_", " "), tone: "info" };
  }
}

const dot: Record<Tone, string> = {
  ok: "bg-emerald-500", warn: "bg-amber-500", danger: "bg-rose-500", info: "bg-brand-500",
};

/** Failed attempts that happened between the previous sign-in and this one. */
function failedSincePrevious(items: ActivityItem[]): number {
  const firstOk = items.findIndex((i) => i.event === "LOGIN" && i.outcome === "SUCCESS");
  if (firstOk < 0) return 0;
  let n = 0;
  for (const i of items.slice(firstOk + 1)) {
    if (i.event === "LOGIN" && i.outcome === "SUCCESS") break;
    if (i.event === "LOGIN" && i.outcome === "FAIL_AUTH") n++;
  }
  return n;
}

export default function Dashboard({ session, onSignOut, onEnded }: Props) {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(1000);

  const load = useCallback(async () => {
    try {
      setMe(await api.get<MeResponse>("/api/v1/me"));
      setError(null);
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.status === 403) onEnded("revoked", e.correlationId);
        else if (e.status === 401) onEnded("expired", e.correlationId);
        else setError("We could not refresh your security status.");
      } else setError("We could not reach the portal.");
    }
  }, [onEnded]);

  useEffect(() => { void load(); }, [load]);
  useInterval(() => void load(), 10_000);

  const remaining = (new Date(me?.session.expires_at ?? session.expiresAt).getTime() - now) / 1000;
  useEffect(() => { if (remaining <= 0) onEnded("expired", null); }, [remaining, onEnded]);

  const failed = useMemo(() => (me ? failedSincePrevious(me.recent_activity) : 0), [me]);
  const first = (me?.account.display_name ?? session.displayName).split(" ")[0];

  async function signOut() {
    try { await api.post("/api/v1/auth/logout"); } catch { /* the session is dropped locally either way */ }
    onSignOut();
  }

  return (
    <>
      <Header right={
        <div className="flex items-center gap-3">
          <span className="hidden text-sm text-slate-600 sm:block">{me?.account.display_name ?? session.displayName}</span>
          <button className="btn-quiet !py-2" onClick={signOut}>Sign out</button>
        </div>} />
      <main className="mx-auto max-w-5xl space-y-6 px-5 py-8">
        <div className="animate-rise">
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Welcome back, {first}.</h1>
          <p className="text-sm text-slate-500">{me?.account.department ?? "\u00a0"}</p>
        </div>

        {failed > 0 && (
          <div role="alert" className="animate-rise flex gap-3 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
            <span className="mt-0.5 text-amber-600">⚠</span>
            <div className="text-sm text-amber-900">
              <p className="font-semibold">
                {failed} failed sign-in {failed === 1 ? "attempt" : "attempts"} on your account since your previous visit.
              </p>
              <p className="mt-0.5 text-amber-800">If that was not you, change your password and tell the security desk.</p>
            </div>
          </div>
        )}
        {error && <p role="status" className="rounded-xl bg-slate-100 px-3.5 py-2 text-sm text-slate-600">{error}</p>}

        <div className="grid gap-5 md:grid-cols-3">
          <section className="card animate-rise p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Account protection</p>
            <p className="mt-3 flex items-center gap-2 text-lg font-bold text-emerald-700">
              <Shield className="h-6 w-6" /> {me?.account.account_status === "ACTIVE" ? "Protected" : "Checking…"}
            </p>
            <p className="mt-2 text-sm text-slate-600">Your password is stored only as a salted hash. Repeated failures lock the account.</p>
          </section>
          <section className="card animate-rise p-5" style={{ animationDelay: ".05s" }}>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">This session</p>
            <p className={`mt-3 font-mono text-3xl font-bold tabular-nums ${remaining < 120 ? "text-amber-600" : "text-slate-900"}`}>
              {mmss(remaining)}
            </p>
            <p className="mt-2 text-sm text-slate-600">
              You are signed out automatically for your safety. Started {timeAgo(me?.session.created_at, now)}.
            </p>
          </section>
          <section className="card animate-rise p-5" style={{ animationDelay: ".1s" }}>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Previous sign-in</p>
            <p className="mt-3 text-lg font-bold text-slate-900">{timeAgo(previousLogin(me), now)}</p>
            <p className="mt-2 text-sm text-slate-600">{dateTime(previousLogin(me))}</p>
          </section>
        </div>

        <div className="grid gap-5 md:grid-cols-[1.4fr_1fr]">
          <section className="card animate-rise p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-bold text-slate-900">Recent security activity</h2>
              <span className="text-xs text-slate-400">updates every 10 s</span>
            </div>
            {!me ? (
              <p className="text-sm text-slate-500">Loading…</p>
            ) : me.recent_activity.length === 0 ? (
              <p className="text-sm text-slate-500">No activity yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {me.recent_activity.slice(0, 8).map((a, i) => {
                  const d = describe(a);
                  return (
                    <li key={`${a.ts}-${i}`} className="flex items-start gap-3 py-3">
                      <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${dot[d.tone]}`} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-800">{d.text}</p>
                        <p className="text-xs text-slate-500">
                          {dateTime(a.ts)}{a.ip ? ` · from ${a.ip}` : ""}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="card animate-rise p-5" style={{ animationDelay: ".05s" }}>
            <h2 className="mb-4 font-bold text-slate-900">Campus services</h2>
            <ul className="space-y-3 text-sm">
              {[["Next class", "Network Security · Room B204 · 14:00"],
                ["Library", "2 loans · 1 due in 3 days"],
                ["Fees", "Paid in full for this term"]].map(([k, v]) => (
                <li key={k} className="rounded-xl bg-slate-50 px-3.5 py-3">
                  <p className="text-xs font-semibold text-slate-500">{k}</p>
                  <p className="text-slate-800">{v}</p>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-slate-400">Sample data for the demo.</p>
          </section>
        </div>
      </main>
      <Footer />
    </>
  );
}

function previousLogin(me: MeResponse | null): string | null {
  if (!me) return null;
  const oks = me.recent_activity.filter((a) => a.event === "LOGIN" && a.outcome === "SUCCESS");
  return oks[1]?.ts ?? null;
}
