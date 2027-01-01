"""All security decisions live here, on the server. The browser only ever sends credentials."""
from __future__ import annotations

import hashlib
import threading
import time
from collections import defaultdict, deque

from .alerts import AlertService
from .audit import Audit, now_iso
from .config import Settings
from .realtime import EventHub
from .security import (burn_dummy_hash, clean_text, hash_token, new_alert_id, new_token,
                       safe, verify_credential)
from .stores import Store, StoreNotFound

GENERIC_LOGIN_ERROR = "Invalid username or password"
LOCKED = {"user": "QUARANTINED", "officer": "LOCKED"}
COLL = {"user": "users", "officer": "officers"}
EVENT = {"user": "LOGIN", "officer": "OFFICER_LOGIN"}


class SlidingLimiter:
    def __init__(self, limit: int, window: float = 60.0) -> None:
        self.limit, self.window = limit, window
        self._hits: dict[str, deque] = defaultdict(deque)
        self._lock = threading.Lock()

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            q = self._hits[key]
            while q and now - q[0] > self.window:
                q.popleft()
            if len(q) >= self.limit:
                return False
            q.append(now)
            return True


def iso(ts: float) -> str:
    import datetime
    return datetime.datetime.fromtimestamp(ts, datetime.timezone.utc).isoformat()


def public_account(uid: str, doc: dict) -> dict:
    """The only shape in which an account ever leaves the server: no hash, salt or token."""
    return {
        "user_id": uid, "display_name": doc.get("display_name", uid),
        "department": doc.get("department", ""), "account_status": doc.get("account_status", "ACTIVE"),
        "fail_count": int(doc.get("fail_count", 0)), "risk_score": int(doc.get("risk_score", 0)),
        "last_login_at": doc.get("last_login_at"), "last_failed_at": doc.get("last_failed_at"),
        "quarantined_at": doc.get("quarantined_at"), "created_at": doc.get("created_at"),
    }


class Gateway:
    def __init__(self, settings: Settings, store: Store, hub: EventHub, audit: Audit,
                 bus, alerts: AlertService) -> None:
        self.s, self.store, self.hub, self.audit, self.bus, self.alerts = settings, store, hub, audit, bus, alerts
        self.unlock_limiter = SlidingLimiter(settings.unlock_requests_per_minute)

    # ------------------------------------------------------------------ sessions
    def _revoke_sessions(self, kind: str, subject_id: str) -> int:
        """Mark sessions revoked (kept until expiry) so the client can be told *why* it was cut off."""
        rows = self.store.query_eq("sessions", "subject_key", f"{kind}:{subject_id}")
        for r in rows:
            self.store.update("sessions", r["_id"], {"revoked": "QUARANTINED"})
        return len(rows)

    def _create_session(self, kind: str, subject_id: str, role: str | None, ip: str) -> tuple[str, float]:
        token, token_hash = new_token()
        ttl = self.s.user_session_ttl if kind == "user" else self.s.officer_session_ttl
        expires = time.time() + ttl
        self.store.set("sessions", token_hash, {
            "subject_key": f"{kind}:{subject_id}", "subject_type": kind, "subject_id": subject_id,
            "role": role, "created_at": now_iso(), "expires_at": expires, "ip": ip})
        return token, expires

    def resolve_session(self, kind: str, token: str | None) -> tuple[dict, dict] | None:
        if not token:
            return None
        h = hash_token(token)
        sess = self.store.get("sessions", h)
        if not sess or sess.get("subject_type") != kind:
            return None
        if sess["expires_at"] < time.time():
            self.store.delete("sessions", h)
            return None
        subject = self.store.get(COLL[kind], sess["subject_id"])
        if subject is None:
            self.store.delete("sessions", h)
            return None
        return {**sess, "token_hash": h}, subject

    def logout(self, token_hash: str) -> None:
        self.store.delete("sessions", token_hash)

    # ------------------------------------------------------------------ login
    def authenticate(self, kind: str, username: str, password: str, ip: str, corr: str) -> tuple[int, dict]:
        coll, event, uid = COLL[kind], EVENT[kind], username.strip()
        doc = self.store.get(coll, uid)

        if doc is None:                                   # no user enumeration: same answer, same cost
            burn_dummy_hash(password, self.s.pbkdf2_rounds)
            masked = "unknown-" + hashlib.sha256(uid.encode()).hexdigest()[:8]
            self.audit.log(corr, event, "USER_NOT_FOUND", user_id=masked, ip=ip)
            return 401, {"decision": "DENY", "detail": GENERIC_LOGIN_ERROR}

        if doc.get("account_status") == LOCKED[kind]:     # refuse even the right password
            self.audit.log(corr, event, "DENY_QUARANTINED", user_id=uid, ip=ip)
            return 403, {"decision": "BLOCK_AND_QUARANTINE", "account_status": LOCKED[kind],
                         "detail": "Account is quarantined. Contact the security desk."}

        if verify_credential(password, doc):
            token, expires = self._create_session(kind, uid, doc.get("role"), ip)
            self.store.update(coll, uid, {"fail_count": 0, "risk_score": 5 if kind == "user" else 0,
                                          "last_login_at": now_iso()})
            self.audit.log(corr, event, "SUCCESS", user_id=uid, ip=ip, fails_reset=True)
            self._emit_account(kind, uid)
            return 200, {"decision": "ALLOW", "session_token": token, "expires_at": iso(expires),
                         "user_id": uid, "display_name": doc.get("display_name", uid),
                         "role": doc.get("role")}

        fails = self.store.increment(coll, uid, "fail_count")     # atomic, server-side
        risk = min(100, fails * 20) if kind == "user" else 0
        self.store.update(coll, uid, {"last_failed_at": now_iso(), "risk_score": risk})

        if fails >= self.s.max_fails:
            risk = 85
            self.store.update(coll, uid, {"account_status": LOCKED[kind], "risk_score": risk,
                                          "quarantined_at": now_iso()})
            self._revoke_sessions(kind, uid)
            alert_id = None
            if fails == self.s.max_fails:                 # the 5th failure raises exactly one alert
                alert_id = new_alert_id()
                self.bus.publish({
                    "alert_id": alert_id, "corr_id": corr, "user_id": uid, "subject_type": kind,
                    "kind": "BRUTE_FORCE", "severity": "HIGH" if kind == "user" else "CRITICAL",
                    "triggered_rule": "BRUTE_FORCE_5_FAILED_LOGINS" if kind == "user"
                    else "OFFICER_BRUTE_FORCE_5_FAILED_LOGINS",
                    "failed_attempts": fails, "risk_score": risk,
                    "action": "ACCOUNT_QUARANTINED" if kind == "user" else "OFFICER_ACCOUNT_LOCKED",
                    "timestamp": now_iso()})
            self.audit.log(corr, event, "QUARANTINED", user_id=uid, ip=ip, fails=fails, risk=risk,
                           alert_id=alert_id)
            self._emit_account(kind, uid)
            return 403, {"decision": "BLOCK_AND_QUARANTINE", "account_status": LOCKED[kind],
                         "risk_score": risk, "triggered_rules": ["BRUTE_FORCE_5_FAILED_LOGINS"],
                         "detail": "Too many failed attempts. Account quarantined."}

        self.audit.log(corr, event, "FAIL_AUTH", user_id=uid, ip=ip, fails=fails, risk=risk)
        self._emit_account(kind, uid)
        return 401, {"decision": "DENY", "detail": GENERIC_LOGIN_ERROR}

    def _emit_account(self, kind: str, uid: str) -> None:
        if kind != "user":
            return
        doc = self.store.get("users", uid)
        if doc:
            self.hub.publish("account", public_account(uid, doc))

    # ------------------------------------------------------------------ officer actions
    def unquarantine(self, uid: str, officer: str, reason: str, ip: str, corr: str) -> tuple[int, dict]:
        doc = self.store.get("users", uid)
        if doc is None:
            self.audit.log(corr, "OFFICER_UNQUARANTINE", "NOT_FOUND", user_id=uid, actor=officer, ip=ip)
            return 404, {"detail": "User not found"}
        if doc.get("account_status") != "QUARANTINED":
            self.audit.log(corr, "OFFICER_UNQUARANTINE", "NOT_QUARANTINED", user_id=uid, actor=officer, ip=ip)
            return 409, {"detail": "Account is not quarantined"}
        reason = clean_text(reason, 200)
        self.store.update("users", uid, {"account_status": "ACTIVE", "fail_count": 0, "risk_score": 0,
                                         "quarantined_at": None})
        self._resolve_alerts(uid, officer, f"Account restored: {reason}")
        self.audit.log(corr, "OFFICER_UNQUARANTINE", "RESTORED", user_id=uid, actor=officer, ip=ip,
                       reason=reason)
        self._emit_account("user", uid)
        return 200, {"account": public_account(uid, self.store.get("users", uid))}

    def quarantine(self, uid: str, officer: str, reason: str, ip: str, corr: str) -> tuple[int, dict]:
        doc = self.store.get("users", uid)
        if doc is None:
            return 404, {"detail": "User not found"}
        if doc.get("account_status") == "QUARANTINED":
            return 409, {"detail": "Account is already quarantined"}
        reason = clean_text(reason, 200)
        self.store.update("users", uid, {"account_status": "QUARANTINED", "risk_score": 90,
                                         "quarantined_at": now_iso()})
        self._revoke_sessions("user", uid)
        self.audit.log(corr, "OFFICER_QUARANTINE", "QUARANTINED", user_id=uid, actor=officer, ip=ip,
                       reason=reason)
        self._emit_account("user", uid)
        return 200, {"account": public_account(uid, self.store.get("users", uid))}

    def _resolve_alerts(self, uid: str, officer: str, resolution: str) -> None:
        for a in self.store.query_eq("alerts", "user_id", uid):
            if a.get("status") != "RESOLVED":
                self.store.update("alerts", a["_id"], {"status": "RESOLVED", "resolved_by": officer,
                                                       "resolution": resolution})
                self.hub.publish("alert", {**self.store.get("alerts", a["_id"])})

    def set_alert_status(self, alert_id: str, officer: str, status: str, note: str,
                         ip: str, corr: str) -> tuple[int, dict]:
        alert = self.store.get("alerts", alert_id)
        if alert is None:
            return 404, {"detail": "Alert not found"}
        fields: dict = {"status": status}
        if status == "ACKNOWLEDGED":
            fields["acknowledged_by"] = officer
        if status == "RESOLVED":
            fields.update({"resolved_by": officer, "resolution": clean_text(note, 200)})
        try:
            self.store.update("alerts", alert_id, fields)
        except StoreNotFound:
            return 404, {"detail": "Alert not found"}
        self.audit.log(corr, "ALERT_" + status, "UPDATED", user_id=alert["user_id"], actor=officer,
                       ip=ip, alert_id=alert_id)
        updated = self.store.get("alerts", alert_id)
        self.hub.publish("alert", updated)
        return 200, {"alert": updated}

    # ------------------------------------------------------------------ user self-service
    def request_unlock(self, username: str, message: str, ip: str, corr: str) -> None:
        """Always answers the same way (no enumeration); only quarantined users create a case."""
        if not self.unlock_limiter.allow(ip):
            self.audit.log(corr, "UNLOCK_REQUEST", "RATE_LIMITED", ip=ip)
            return
        uid = username.strip()
        doc = self.store.get("users", uid)
        if not doc or doc.get("account_status") != "QUARANTINED":
            self.audit.log(corr, "UNLOCK_REQUEST", "IGNORED", user_id=safe(uid), ip=ip)
            return
        for a in self.store.query_eq("alerts", "user_id", uid):
            if a.get("kind") == "UNLOCK_REQUEST" and a.get("status") != "RESOLVED":
                self.audit.log(corr, "UNLOCK_REQUEST", "DUPLICATE", user_id=uid, ip=ip)
                return
        alert_id = new_alert_id()
        self.bus.publish({
            "alert_id": alert_id, "corr_id": corr, "user_id": uid, "subject_type": "user",
            "kind": "UNLOCK_REQUEST", "severity": "MEDIUM", "triggered_rule": "USER_UNLOCK_REQUEST",
            "failed_attempts": int(doc.get("fail_count", 0)), "risk_score": int(doc.get("risk_score", 0)),
            "action": "REVIEW_REQUESTED", "message": clean_text(message, 280), "timestamp": now_iso()})
        self.audit.log(corr, "UNLOCK_REQUEST", "CREATED", user_id=uid, ip=ip, alert_id=alert_id)

    def user_activity(self, uid: str, limit: int = 25) -> list[dict]:
        keep = {"LOGIN", "OFFICER_UNQUARANTINE", "OFFICER_QUARANTINE", "UNLOCK_REQUEST"}
        rows = self.store.list("audit", order_by="ts", descending=True, limit=1000)
        out = []
        for r in rows:
            if r.get("user_id") == uid and r.get("event") in keep:
                out.append({"ts": r["ts"], "event": r["event"], "outcome": r["outcome"],
                            "ip": r.get("ip"), "corr_id": r.get("corr_id")})
            if len(out) >= limit:
                break
        return out
