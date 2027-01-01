from __future__ import annotations

from fastapi import Request

from .runtime import Runtime


class ApiError(Exception):
    def __init__(self, status: int, detail: str, **extra) -> None:
        self.status, self.detail, self.extra = status, detail, extra


def rt(request: Request) -> Runtime:
    return request.app.state.rt


def corr(request: Request) -> str:
    return request.state.corr_id


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def bearer(request: Request) -> str | None:
    h = request.headers.get("authorization", "")
    return h[7:].strip() if h.lower().startswith("bearer ") else None


def current_user(request: Request) -> dict:
    r = rt(request)
    res = r.gateway.resolve_session("user", bearer(request))
    if not res:
        r.audit.log(corr(request), "SESSION", "DENIED_NO_SESSION", ip=client_ip(request),
                    path=request.url.path)
        raise ApiError(401, "Not authenticated")
    sess, user = res
    if sess.get("revoked") or user.get("account_status") == "QUARANTINED":
        if user.get("account_status") == "QUARANTINED":      # tell the portal why the session ended
            raise ApiError(403, "Account quarantined", account_status="QUARANTINED")
        r.gateway.logout(sess["token_hash"])                 # restored since: the old session stays dead
        raise ApiError(401, "Not authenticated")
    return {"session": sess, "user": user, "user_id": sess["subject_id"]}


def current_officer(request: Request) -> dict:
    r = rt(request)
    res = r.gateway.resolve_session("officer", bearer(request))
    if not res:
        r.audit.log(corr(request), "OFFICER_SESSION", "DENIED_NO_SESSION", ip=client_ip(request),
                    path=request.url.path)
        raise ApiError(401, "Not authenticated")
    sess, officer = res
    if sess.get("revoked") or officer.get("account_status") == "LOCKED":
        raise ApiError(403, "Officer account locked")
    return {"session": sess, "officer": officer, "officer_id": sess["subject_id"],
            "role": officer.get("role", "analyst")}


def require_lead(request: Request) -> dict:
    ctx = current_officer(request)
    if ctx["role"] != "lead":
        rt(request).audit.log(corr(request), "OFFICER_ACTION", "DENIED_ROLE", actor=ctx["officer_id"],
                              ip=client_ip(request), path=request.url.path, role=ctx["role"])
        raise ApiError(403, "This action requires the lead role")
    return ctx
