import { useCallback, useEffect, useState } from "react";
import type { LoginOk } from "@phishtrace/shared";
import Dashboard from "./Dashboard";
import Locked from "./Locked";
import Login from "./Login";
import { loadSession, saveSession, setUnauthorizedHandler, type StoredSession } from "./session";

type View =
  | { name: "login"; notice: string | null }
  | { name: "locked"; username: string; correlationId: string | null; reason: "locked" | "revoked" }
  | { name: "dashboard"; session: StoredSession };

function initial(): View {
  const s = loadSession();
  return s && new Date(s.expiresAt).getTime() > Date.now()
    ? { name: "dashboard", session: s }
    : { name: "login", notice: null };
}

export default function App() {
  const [view, setView] = useState<View>(initial);

  const toLogin = useCallback((notice: string | null = null) => {
    saveSession(null);
    setView({ name: "login", notice });
  }, []);

  useEffect(() => setUnauthorizedHandler(() => toLogin("Your session has ended. Please sign in again.")), [toLogin]);

  const onEnded = useCallback((reason: "revoked" | "expired", correlationId: string | null) => {
    const uid = loadSession()?.userId ?? "";
    saveSession(null);
    if (reason === "revoked") setView({ name: "locked", username: uid, correlationId, reason: "revoked" });
    else setView({ name: "login", notice: "Your session has ended. Please sign in again." });
  }, []);

  switch (view.name) {
    case "login":
      return (
        <Login
          notice={view.notice}
          onSuccess={(r: LoginOk) => {
            const s: StoredSession = { token: r.session_token, expiresAt: r.expires_at, userId: r.user_id, displayName: r.display_name };
            saveSession(s);
            setView({ name: "dashboard", session: s });
          }}
          onLocked={(username, correlationId) => setView({ name: "locked", username, correlationId, reason: "locked" })}
        />
      );
    case "locked":
      return <Locked username={view.username} correlationId={view.correlationId} reason={view.reason} onBack={() => toLogin()} />;
    case "dashboard":
      return <Dashboard session={view.session} onSignOut={() => toLogin()} onEnded={onEnded} />;
  }
}
