"""SOC officer API. Separate login, separate sessions, role checks on every route."""
from __future__ import annotations

import asyncio
import datetime
import json
import time
from collections import Counter

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse, StreamingResponse

from ..deps import (ApiError, bearer, client_ip, corr, current_officer, require_lead, rt)
from ..gateway import iso, public_account
from ..schemas import LoginRequest, NoteRequest, ReasonRequest

router = APIRouter(prefix="/api/v1/officer", tags=["officer"])


def _ok(body: dict, request: Request, status: int = 200) -> JSONResponse:
    return JSONResponse(status_code=status, content={**body, "correlation_id": corr(request)})


def _strip(row: dict) -> dict:
    return {k: v for k, v in row.items() if k != "_id"}


# --------------------------------------------------------------------- auth
@router.post("/auth/login")
def officer_login(body: LoginRequest, request: Request):
    status, payload = rt(request).gateway.authenticate(
        "officer", body.username, body.password, client_ip(request), corr(request))
    return _ok(payload, request, status)


@router.post("/auth/logout")
def officer_logout(request: Request, ctx: dict = Depends(current_officer)):
    r = rt(request)
    r.gateway.logout(ctx["session"]["token_hash"])
    r.audit.log(corr(request), "OFFICER_LOGOUT", "SUCCESS", actor=ctx["officer_id"], ip=client_ip(request))
    return _ok({"detail": "Signed out"}, request)


@router.get("/me")
def officer_me(request: Request, ctx: dict = Depends(current_officer)):
    o = ctx["officer"]
    return _ok({"officer": {"officer_id": ctx["officer_id"], "display_name": o.get("display_name"),
                            "role": ctx["role"], "last_login_at": o.get("last_login_at")},
                "session": {"expires_at": iso(ctx["session"]["expires_at"])},
                "features": {"lab": rt(request).settings.enable_lab}}, request)


# ------------------------------------------------------------------ overview
def _minute(ts: str) -> str:
    return ts[:16] + ":00+00:00"


@router.get("/overview")
def overview(request: Request, ctx: dict = Depends(current_officer)):
    r = rt(request)
    users = r.store.list("users")
    alerts = r.store.list("alerts")
    rows = r.store.list("audit", order_by="ts", descending=True, limit=2000)
    now = datetime.datetime.now(datetime.timezone.utc)
    cut15 = (now - datetime.timedelta(minutes=15)).isoformat()
    cut60 = (now - datetime.timedelta(minutes=60)).isoformat()

    fail_out, block_out = {"FAIL_AUTH", "USER_NOT_FOUND"}, {"QUARANTINED", "DENY_QUARANTINED"}
    buckets: dict[str, dict] = {}
    for i in range(30, -1, -1):
        t = (now - datetime.timedelta(minutes=i)).replace(second=0, microsecond=0).isoformat()
        buckets[t] = {"t": t, "success": 0, "failed": 0, "blocked": 0}
    fails_by_ip: Counter = Counter()
    fails_by_user: Counter = Counter()
    ev15 = fail15 = ok15 = 0
    for row in rows:
        ts = row["ts"]
        if row.get("event") == "LOGIN":
            key = _minute(ts)
            b = buckets.get(key)
            outcome = row.get("outcome")
            if b:
                if outcome == "SUCCESS":
                    b["success"] += 1
                elif outcome in fail_out:
                    b["failed"] += 1
                elif outcome in block_out:
                    b["blocked"] += 1
            if ts >= cut60 and outcome in fail_out | block_out:
                if row.get("ip"):
                    fails_by_ip[row["ip"]] += 1
                if row.get("user_id"):
                    fails_by_user[row["user_id"]] += 1
            if ts >= cut15:
                if outcome == "SUCCESS":
                    ok15 += 1
                elif outcome in fail_out:
                    fail15 += 1
        if ts >= cut15:
            ev15 += 1

    return _ok({
        "metrics": {
            "total_users": len(users),
            "active_users": sum(1 for u in users if u.get("account_status") == "ACTIVE"),
            "quarantined_users": sum(1 for u in users if u.get("account_status") == "QUARANTINED"),
            "open_alerts": sum(1 for a in alerts if a.get("status") == "OPEN"),
            "events_15m": ev15, "failed_logins_15m": fail15, "successful_logins_15m": ok15,
        },
        "series": list(buckets.values()),
        "top_source_ips": [{"ip": k, "failures": v} for k, v in fails_by_ip.most_common(5)],
        "top_targeted_accounts": [{"user_id": k, "failures": v} for k, v in fails_by_user.most_common(5)],
        "pipeline": {
            "store": {"backend": r.store.name, "healthy": r.store.ping()},
            "alert_bus": {"backend": getattr(r.bus, "name", "?"), "healthy": r.bus.ping()},
            "stream_clients": r.hub.clients,
            "password_hash": f"PBKDF2-SHA256 x{r.settings.pbkdf2_rounds:,}",
            "lockout_threshold": r.settings.max_fails,
        },
    }, request)


# ------------------------------------------------------------------ accounts
@router.get("/accounts")
def accounts(request: Request, ctx: dict = Depends(current_officer)):
    r = rt(request)
    rows = sorted(r.store.list("users"), key=lambda u: u["_id"])
    return _ok({"accounts": [public_account(u["_id"], u) for u in rows]}, request)


@router.get("/accounts/{uid}")
def account_detail(uid: str, request: Request, ctx: dict = Depends(current_officer)):
    r = rt(request)
    doc = r.store.get("users", uid)
    if doc is None:
        raise ApiError(404, "User not found")
    timeline = [_strip(a) for a in r.store.list("audit", order_by="ts", descending=True, limit=1000)
                if a.get("user_id") == uid][:60]
    alerts = sorted((_strip(a) for a in r.store.query_eq("alerts", "user_id", uid)),
                    key=lambda a: a["created_at"], reverse=True)
    sessions = [x for x in r.store.query_eq("sessions", "subject_key", f"user:{uid}") if not x.get("revoked")]
    return _ok({"account": public_account(uid, doc), "timeline": timeline, "alerts": alerts,
                "active_sessions": len(sessions)}, request)


@router.post("/accounts/{uid}/unquarantine")
def unquarantine(uid: str, body: ReasonRequest, request: Request, ctx: dict = Depends(require_lead)):
    status, payload = rt(request).gateway.unquarantine(
        uid, ctx["officer_id"], body.reason, client_ip(request), corr(request))
    return _ok(payload, request, status)


@router.post("/accounts/{uid}/quarantine")
def quarantine(uid: str, body: ReasonRequest, request: Request, ctx: dict = Depends(require_lead)):
    status, payload = rt(request).gateway.quarantine(
        uid, ctx["officer_id"], body.reason, client_ip(request), corr(request))
    return _ok(payload, request, status)


# -------------------------------------------------------------------- alerts
@router.get("/alerts")
def list_alerts(request: Request, status: str | None = None, ctx: dict = Depends(current_officer)):
    rows = [_strip(a) for a in rt(request).store.list("alerts")]
    if status:
        rows = [a for a in rows if a["status"] == status.upper()]
    rows.sort(key=lambda a: a["created_at"], reverse=True)
    return _ok({"alerts": rows}, request)


@router.post("/alerts/{alert_id}/acknowledge")
def ack_alert(alert_id: str, request: Request, ctx: dict = Depends(current_officer)):
    status, payload = rt(request).gateway.set_alert_status(
        alert_id, ctx["officer_id"], "ACKNOWLEDGED", "", client_ip(request), corr(request))
    return _ok(payload, request, status)


@router.post("/alerts/{alert_id}/resolve")
def resolve_alert(alert_id: str, body: NoteRequest, request: Request, ctx: dict = Depends(require_lead)):
    status, payload = rt(request).gateway.set_alert_status(
        alert_id, ctx["officer_id"], "RESOLVED", body.note, client_ip(request), corr(request))
    return _ok(payload, request, status)


# --------------------------------------------------------------------- audit
@router.get("/audit")
def audit_log(request: Request, limit: int = 200, event: str | None = None,
              outcome: str | None = None, user_id: str | None = None, corr_id: str | None = None,
              ctx: dict = Depends(current_officer)):
    limit = max(1, min(limit, 500))
    rows = rt(request).store.list("audit", order_by="ts", descending=True, limit=2000)
    out = []
    for row in rows:
        if event and row.get("event") != event:
            continue
        if outcome and row.get("outcome") != outcome:
            continue
        if user_id and row.get("user_id") != user_id:
            continue
        if corr_id and row.get("corr_id") != corr_id:
            continue
        out.append(_strip(row))
        if len(out) >= limit:
            break
    return _ok({"records": out}, request)


# -------------------------------------------------------------------- stream
def _sse(event: dict) -> str:
    return f"id: {event['id']}\nevent: {event['type']}\ndata: {json.dumps(event['data'])}\n\n"


@router.get("/stream")
async def stream(request: Request, ctx: dict = Depends(current_officer)):
    r = rt(request)
    q = r.hub.subscribe()
    token = bearer(request)

    async def gen():
        try:
            yield "retry: 3000\n\n"
            yield _sse({"id": 0, "type": "hello", "data": {"officer": ctx["officer_id"],
                                                          "role": ctx["role"]}})
            last_check = time.monotonic()
            while True:
                if await request.is_disconnected():
                    break
                try:
                    event = await asyncio.wait_for(q.get(), timeout=5)
                    yield _sse(event)
                except asyncio.TimeoutError:
                    yield ": ping\n\n"
                if time.monotonic() - last_check > 5:      # a logged-out or expired officer is cut off
                    last_check = time.monotonic()
                    ok = await asyncio.to_thread(r.gateway.resolve_session, "officer", token)
                    if not ok:
                        yield _sse({"id": 0, "type": "bye", "data": {"reason": "session_ended"}})
                        break
        finally:
            r.hub.unsubscribe(q)

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})
