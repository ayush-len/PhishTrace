"""Customer-facing API: sign in, my security status, request an unlock."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse

from ..deps import bearer, client_ip, corr, current_user, rt
from ..gateway import iso, public_account
from ..schemas import LoginRequest, UnlockRequest

router = APIRouter(prefix="/api/v1", tags=["portal"])


def _reply(status: int, body: dict, corr_id: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={**body, "correlation_id": corr_id})


@router.post("/auth/login")
def login(body: LoginRequest, request: Request):
    status, payload = rt(request).gateway.authenticate(
        "user", body.username, body.password, client_ip(request), corr(request))
    return _reply(status, payload, corr(request))


@router.post("/auth/logout")
def logout(request: Request, ctx: dict = Depends(current_user)):
    r = rt(request)
    r.gateway.logout(ctx["session"]["token_hash"])
    r.audit.log(corr(request), "LOGOUT", "SUCCESS", user_id=ctx["user_id"], ip=client_ip(request))
    return _reply(200, {"detail": "Signed out"}, corr(request))


@router.post("/auth/unlock-request", status_code=202)
def unlock_request(body: UnlockRequest, request: Request):
    rt(request).gateway.request_unlock(body.username, body.message, client_ip(request), corr(request))
    # Identical answer whether or not the account exists or is locked.
    return _reply(202, {"detail": "If this account is locked, the security team has been notified."},
                  corr(request))


@router.get("/me")
def me(request: Request, ctx: dict = Depends(current_user)):
    r = rt(request)
    acct = public_account(ctx["user_id"], ctx["user"])
    return {
        "account": {k: acct[k] for k in ("user_id", "display_name", "department", "account_status",
                                         "last_login_at", "created_at")},
        "session": {"expires_at": iso(ctx["session"]["expires_at"]),
                    "created_at": ctx["session"]["created_at"], "ip": ctx["session"].get("ip")},
        "recent_activity": r.gateway.user_activity(ctx["user_id"]),
        "correlation_id": corr(request),
    }
