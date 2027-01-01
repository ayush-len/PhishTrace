import { useCallback, useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import type { LoginOk, OfficerMe } from "@phishtrace/shared";
import Accounts from "./Accounts";
import Alerts from "./Alerts";
import AuditView from "./AuditView";
import Lab from "./Lab";
import Layout from "./Layout";
import { LiveProvider } from "./live";
import Login from "./Login";
import Overview from "./Overview";
import Verify from "./Verify";
import { api, loadSession, saveSession, setUnauthorizedHandler } from "./session";

export default function App() {
  const [me, setMe] = useState<OfficerMe | null>(null);
  const [checking, setChecking] = useState(() => !!loadSession());
  const [notice, setNotice] = useState<string | null>(null);

  const end = useCallback((msg: string | null = null) => { saveSession(null); setMe(null); setNotice(msg); }, []);
  useEffect(() => setUnauthorizedHandler(() => end("Your session has ended. Please sign in again.")), [end]);

  useEffect(() => {
    if (!loadSession()) return;
    api.get<OfficerMe>("/api/v1/officer/me").then(setMe).catch(() => end()).finally(() => setChecking(false));
  }, [end]);

  async function onLogin(r: LoginOk) {
    saveSession({ token: r.session_token, expiresAt: r.expires_at });
    try { setMe(await api.get<OfficerMe>("/api/v1/officer/me")); setNotice(null); } catch { end("Sign-in failed. Try again."); }
  }

  if (checking) return <div className="grid min-h-screen place-items-center text-slate-400">Restoring session…</div>;
  if (!me) return <Login notice={notice} onSuccess={onLogin} />;
  return (
    <LiveProvider me={me} onEnded={() => end("Your session has ended. Please sign in again.")}>
      <Routes>
        <Route element={<Layout onSignOut={() => end()} />}>
          <Route index element={<Overview />} />
          <Route path="alerts" element={<Alerts />} />
          <Route path="accounts" element={<Accounts />} />
          <Route path="audit" element={<AuditView />} />
          {me.features.lab && <Route path="lab" element={<Lab />} />}
          {me.features.lab && <Route path="verify" element={<Verify />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </LiveProvider>
  );
}
