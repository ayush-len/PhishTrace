import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ApiError, openStream } from "@phishtrace/shared";
import type { Account, Alert, AuditRecord, OfficerMe, Overview, StreamEvent } from "@phishtrace/shared";
import { api, loadSession } from "./session";

export interface Toast { id: number; tone: "ok" | "danger" | "info"; title: string; body?: string }
export type Conn = "connecting" | "live" | "offline";

interface Live {
  me: OfficerMe;
  canLead: boolean;
  conn: Conn;
  overview: Overview | null;
  accounts: Account[];
  alerts: Alert[];
  feed: AuditRecord[];
  freshAlerts: Set<string>;
  toasts: Toast[];
  dismiss: (id: number) => void;
  notify: (t: Omit<Toast, "id">) => void;
  reload: () => Promise<void>;
  acknowledge: (alertId: string) => Promise<void>;
  resolve: (alertId: string, note: string) => Promise<void>;
  quarantine: (uid: string, reason: string) => Promise<boolean>;
  unquarantine: (uid: string, reason: string) => Promise<boolean>;
  labReset: () => Promise<void>;
}

const Ctx = createContext<Live | null>(null);
export const useLive = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useLive outside LiveProvider");
  return v;
};

const FEED_MAX = 300;
const byId = <T,>(rows: T[], key: (r: T) => string) => Object.fromEntries(rows.map((r) => [key(r), r]));

export function LiveProvider({ me, onEnded, children }: { me: OfficerMe; onEnded: () => void; children: ReactNode }) {
  const [conn, setConn] = useState<Conn>("connecting");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [accounts, setAccounts] = useState<Record<string, Account>>({});
  const [alerts, setAlerts] = useState<Record<string, Alert>>({});
  const [feed, setFeed] = useState<AuditRecord[]>([]);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [toasts, setToasts] = useState<Toast[]>([]);
  const loaded = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const seq = useRef(0);

  const notify = useCallback((t: Omit<Toast, "id">) => {
    const id = ++seq.current;
    setToasts((x) => [...x.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), 6500);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((x) => x.filter((y) => y.id !== id)), []);

  const refreshOverview = useCallback(async () => {
    try { setOverview(await api.get<Overview>("/api/v1/officer/overview")); } catch { /* shown via connection state */ }
  }, []);
  const scheduleOverview = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void refreshOverview(), 1200);
  }, [refreshOverview]);

  const reload = useCallback(async () => {
    const [o, a, al, au] = await Promise.all([
      api.get<Overview>("/api/v1/officer/overview"),
      api.get<{ accounts: Account[] }>("/api/v1/officer/accounts"),
      api.get<{ alerts: Alert[] }>("/api/v1/officer/alerts"),
      api.get<{ records: AuditRecord[] }>("/api/v1/officer/audit?limit=120"),
    ]);
    setOverview(o);
    setAccounts(byId(a.accounts, (x) => x.user_id));
    setAlerts(byId(al.alerts, (x) => x.alert_id));
    setFeed(au.records);
    loaded.current = true;
  }, []);

  useEffect(() => { void reload().catch(() => {}); }, [reload]);
  useEffect(() => { const id = setInterval(() => void refreshOverview(), 30_000); return () => clearInterval(id); }, [refreshOverview]);

  useEffect(() => {
    const handle = openStream({
      url: "/api/v1/officer/stream",
      getToken: () => loadSession()?.token ?? null,
      onStatus: setConn,
      onEvent: (e: StreamEvent) => {
        switch (e.type) {
          case "audit":
            setFeed((f) => [e.data, ...f].slice(0, FEED_MAX));
            scheduleOverview();
            break;
          case "account":
            if (e.data.user_id.startsWith("verify_")) break;   // throw-away self-test accounts
            setAccounts((m) => ({ ...m, [e.data.user_id]: e.data }));
            break;
          case "alert": {
            const a = e.data;
            if (a.user_id.startsWith("verify_")) break;
            setAlerts((m) => {
              if (!m[a.alert_id] && loaded.current && a.status === "OPEN") {
                setFresh((s) => new Set(s).add(a.alert_id));
                setTimeout(() => setFresh((s) => { const n = new Set(s); n.delete(a.alert_id); return n; }), 2500);
                notify({ tone: "danger", title: a.kind === "UNLOCK_REQUEST" ? `Unlock request from ${a.user_id}` : `${a.severity} alert: ${a.user_id}`,
                  body: a.kind === "UNLOCK_REQUEST" ? a.message || "No message" : `${a.failed_attempts} failed sign-ins, risk ${a.risk_score}` });
              }
              return { ...m, [a.alert_id]: a };
            });
            scheduleOverview();
            break;
          }
          case "reset": void reload(); break;
          case "bye": onEnded(); break;
          default: break;
        }
      },
    });
    return () => handle.close();
  }, [notify, onEnded, reload, scheduleOverview]);

  const fail = useCallback((e: unknown, what: string) => {
    const detail = e instanceof ApiError ? e.message : "Network error";
    const ref = e instanceof ApiError && e.correlationId ? ` (ref ${e.correlationId})` : "";
    notify({ tone: "danger", title: `${what} failed`, body: detail + ref });
  }, [notify]);

  const acknowledge = useCallback(async (id: string) => {
    try {
      const r = await api.post<{ alert: Alert }>(`/api/v1/officer/alerts/${id}/acknowledge`);
      setAlerts((m) => ({ ...m, [id]: r.alert }));
    } catch (e) { fail(e, "Acknowledge"); }
  }, [fail]);

  const resolve = useCallback(async (id: string, note: string) => {
    try {
      const r = await api.post<{ alert: Alert }>(`/api/v1/officer/alerts/${id}/resolve`, { note });
      setAlerts((m) => ({ ...m, [id]: r.alert }));
      notify({ tone: "ok", title: "Alert resolved", body: id });
    } catch (e) { fail(e, "Resolve"); }
  }, [fail, notify]);

  const change = useCallback((verb: "quarantine" | "unquarantine") => async (uid: string, reason: string) => {
    try {
      const r = await api.post<{ account: Account }>(`/api/v1/officer/accounts/${uid}/${verb}`, { reason });
      setAccounts((m) => ({ ...m, [uid]: r.account }));
      notify({ tone: "ok", title: verb === "quarantine" ? "Account quarantined" : "Account restored", body: uid });
      return true;
    } catch (e) { fail(e, verb === "quarantine" ? "Quarantine" : "Restore"); return false; }
  }, [fail, notify]);

  const labReset = useCallback(async () => {
    try { await api.post("/api/v1/officer/lab/reset"); await reload(); notify({ tone: "ok", title: "Lab reset" }); }
    catch (e) { fail(e, "Reset"); }
  }, [fail, notify, reload]);

  const sortedAlerts = useMemo(() => Object.values(alerts).sort((a, b) => b.created_at.localeCompare(a.created_at)), [alerts]);
  const sortedAccounts = useMemo(() => Object.values(accounts).sort((a, b) => a.user_id.localeCompare(b.user_id)), [accounts]);
  const open = sortedAlerts.filter((a) => a.status === "OPEN").length;
  useEffect(() => { document.title = `${open ? `(${open}) ` : ""}PhishTrace SOC Console`; }, [open]);

  const value: Live = {
    me, canLead: me.officer.role === "lead", conn, overview, accounts: sortedAccounts, alerts: sortedAlerts, feed,
    freshAlerts: fresh, toasts, dismiss, notify, reload, acknowledge, resolve,
    quarantine: change("quarantine"), unquarantine: change("unquarantine"), labReset,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
