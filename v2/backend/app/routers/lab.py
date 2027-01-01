"""Demo-only tools. Registered only when ENABLE_LAB=1 and refused when APP_ENV=production."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse

from ..deps import client_ip, corr, require_lead, rt
from ..seeding import reset_lab
from ..verification import run_verification

router = APIRouter(prefix="/api/v1", tags=["lab"])


@router.post("/officer/lab/reset")
def lab_reset(request: Request, ctx: dict = Depends(require_lead)):
    r = rt(request)
    reset_lab(r.store, r.settings)
    r.audit.log(corr(request), "LAB_RESET", "DONE", actor=ctx["officer_id"], ip=client_ip(request))
    r.hub.publish("reset", {"by": ctx["officer_id"]})
    return JSONResponse({"detail": "Lab reset", "correlation_id": corr(request)})


@router.post("/officer/lab/verify")
async def lab_verify(request: Request, ctx: dict = Depends(require_lead)):
    r = rt(request)
    result = await run_verification(request.app, r)
    return JSONResponse({**result, "correlation_id": corr(request)})


@router.get("/lab/crash")
def lab_crash():
    raise RuntimeError("synthetic failure: this text must never reach a client or a log")
