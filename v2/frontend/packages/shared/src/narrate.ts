import type { AuditRecord } from "./types";

export type Tone = "ok" | "info" | "warn" | "danger" | "muted";

const s = (v: unknown) => (v === undefined || v === null || v === "" ? "?" : String(v));

/** Turns a raw audit record into one SOC-analyst sentence. */
export function narrate(r: AuditRecord): { tone: Tone; text: string } {
  const u = s(r.user_id);
  const ip = r.ip ? ` from ${r.ip}` : "";
  switch (`${r.event}:${r.outcome}`) {
    case "LOGIN:SUCCESS": return { tone: "ok", text: `${u} signed in${ip}` };
    case "LOGIN:FAIL_AUTH": return { tone: "warn", text: `Failed sign-in for ${u}${ip} (${s(r.fails)} of 5, risk ${s(r.risk)})` };
    case "LOGIN:USER_NOT_FOUND": return { tone: "warn", text: `Sign-in attempt for an unknown account${ip}` };
    case "LOGIN:QUARANTINED": return { tone: "danger", text: `${u} quarantined after ${s(r.fails)} failures${ip}, risk ${s(r.risk)}, alert ${s(r.alert_id)}` };
    case "LOGIN:DENY_QUARANTINED": return { tone: "danger", text: `Blocked a sign-in to locked account ${u}${ip}` };
    case "LOGOUT:SUCCESS": return { tone: "muted", text: `${u} signed out` };
    case "ALERT_PUBLISH:PUBLISHED": return { tone: "info", text: `Alert ${s(r.alert_id)} published to Pub/Sub` };
    case "ALERT_PUBLISH:FAILED": return { tone: "danger", text: `Alert ${s(r.alert_id)} could not be published (${s(r.error)})` };
    case "ALERT_RECEIVED:STORED": return { tone: "info", text: `Alert ${s(r.alert_id)} received by the SOC pipeline for ${u}` };
    case "ALERT_ACKNOWLEDGED:UPDATED": return { tone: "info", text: `${s(r.actor)} acknowledged alert ${s(r.alert_id)}` };
    case "ALERT_RESOLVED:UPDATED": return { tone: "ok", text: `${s(r.actor)} resolved alert ${s(r.alert_id)}` };
    case "OFFICER_UNQUARANTINE:RESTORED": return { tone: "ok", text: `${s(r.actor)} restored ${u}: ${s(r.reason)}` };
    case "OFFICER_UNQUARANTINE:NOT_QUARANTINED": return { tone: "muted", text: `${s(r.actor)} tried to restore ${u}, who is not locked` };
    case "OFFICER_QUARANTINE:QUARANTINED": return { tone: "danger", text: `${s(r.actor)} quarantined ${u}: ${s(r.reason)}` };
    case "OFFICER_ACTION:DENIED_ROLE": return { tone: "warn", text: `${s(r.actor)} (${s(r.role)}) was denied ${s(r.path)}: lead role required` };
    case "OFFICER_LOGIN:SUCCESS": return { tone: "info", text: `Officer ${u} signed in${ip}` };
    case "OFFICER_LOGIN:FAIL_AUTH": return { tone: "warn", text: `Failed officer sign-in for ${u}${ip} (${s(r.fails)} of 5)` };
    case "OFFICER_LOGIN:QUARANTINED": return { tone: "danger", text: `Officer account ${u} locked after repeated failures${ip}` };
    case "OFFICER_LOGIN:USER_NOT_FOUND": return { tone: "warn", text: `Officer sign-in attempt for an unknown ID${ip}` };
    case "OFFICER_LOGOUT:SUCCESS": return { tone: "muted", text: `Officer ${s(r.actor)} signed out` };
    case "UNLOCK_REQUEST:CREATED": return { tone: "info", text: `${u} asked the security team to unlock the account` };
    case "UNLOCK_REQUEST:RATE_LIMITED": return { tone: "warn", text: `Unlock requests rate-limited${ip}` };
    case "REQUEST_VALIDATION:INVALID_INPUT": return { tone: "warn", text: `Rejected a malformed request to ${s(r.path)}${ip} (fields: ${s(r.fields)})` };
    case "UNEXPECTED_ERROR:SAFE_HANDLED": return { tone: "danger", text: `Unexpected ${s(r.error)} on ${s(r.path)} handled safely` };
    case "SESSION:DENIED_NO_SESSION": return { tone: "warn", text: `Unauthenticated request to ${s(r.path)}${ip}` };
    case "OFFICER_SESSION:DENIED_NO_SESSION": return { tone: "warn", text: `Unauthenticated request to officer API ${s(r.path)}${ip}` };
    case "LAB_RESET:DONE": return { tone: "muted", text: `${s(r.actor)} reset the lab to its initial state` };
    case "SELF_TEST:COMPLETED": return { tone: "info", text: `Self-verification finished: ${s(r.passed)} of ${s(r.total)} passed` };
    default: return { tone: "muted", text: `${r.event} ${r.outcome}${r.user_id ? ` for ${u}` : ""}`.replaceAll("_", " ") };
  }
}
