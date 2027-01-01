export type AccountStatus = "ACTIVE" | "QUARANTINED";
export type AlertStatus = "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
export type Severity = "MEDIUM" | "HIGH" | "CRITICAL";
export type OfficerRole = "analyst" | "lead";

export interface Account {
  user_id: string;
  display_name: string;
  department: string;
  account_status: AccountStatus;
  fail_count: number;
  risk_score: number;
  last_login_at: string | null;
  last_failed_at: string | null;
  quarantined_at: string | null;
  created_at: string | null;
}

export interface AuditRecord {
  ts: string;
  corr_id: string;
  event: string;
  outcome: string;
  user_id: string | null;
  actor: string | null;
  ip: string | null;
  [extra: string]: unknown;
}

export interface Alert {
  alert_id: string;
  kind: "BRUTE_FORCE" | "UNLOCK_REQUEST";
  severity: Severity;
  rule: string;
  subject_type: "user" | "officer";
  user_id: string;
  failed_attempts: number;
  risk_score: number;
  action: string;
  corr_id: string;
  message: string;
  created_at: string;
  received_at: string;
  status: AlertStatus;
  acknowledged_by: string | null;
  resolved_by: string | null;
  resolution: string | null;
}

export interface LoginOk {
  decision: "ALLOW";
  session_token: string;
  expires_at: string;
  user_id: string;
  display_name: string;
  role: OfficerRole | null;
  correlation_id: string;
}

export interface ActivityItem {
  ts: string;
  event: string;
  outcome: string;
  ip: string | null;
  corr_id: string | null;
}

export interface MeResponse {
  account: Pick<Account, "user_id" | "display_name" | "department" | "account_status" | "last_login_at" | "created_at">;
  session: { expires_at: string; created_at: string; ip: string | null };
  recent_activity: ActivityItem[];
  correlation_id: string;
}

export interface OfficerMe {
  officer: { officer_id: string; display_name: string; role: OfficerRole; last_login_at: string | null };
  session: { expires_at: string };
  features: { lab: boolean };
}

export interface Overview {
  metrics: {
    total_users: number;
    active_users: number;
    quarantined_users: number;
    open_alerts: number;
    events_15m: number;
    failed_logins_15m: number;
    successful_logins_15m: number;
  };
  series: { t: string; success: number; failed: number; blocked: number }[];
  top_source_ips: { ip: string; failures: number }[];
  top_targeted_accounts: { user_id: string; failures: number }[];
  pipeline: {
    store: { backend: string; healthy: boolean };
    alert_bus: { backend: string; healthy: boolean };
    stream_clients: number;
    password_hash: string;
    lockout_threshold: number;
  };
}

export interface AccountDetail {
  account: Account;
  timeline: AuditRecord[];
  alerts: Alert[];
  active_sessions: number;
}

export interface VerifyResult {
  ran_at: string;
  runs: number;
  passed: number;
  total: number;
  results: { id: string; name: string; description: string; passed: boolean; detail: string }[];
}

export type StreamEvent =
  | { type: "hello"; data: { officer: string; role: OfficerRole } }
  | { type: "audit"; data: AuditRecord }
  | { type: "alert"; data: Alert }
  | { type: "account"; data: Account }
  | { type: "reset"; data: { by: string } }
  | { type: "bye"; data: { reason: string } };
