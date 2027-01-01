"""PhishTrace v2 application factory."""
from __future__ import annotations

import asyncio
import contextlib
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import __version__
from .config import Settings, load_settings
from .deps import ApiError, client_ip
from .routers import auth, lab, officer
from .runtime import build_runtime
from .security import new_corr_id, safe
from .seeding import seed_all

SECURITY_HEADERS = {
    b"x-content-type-options": b"nosniff",
    b"x-frame-options": b"DENY",
    b"referrer-policy": b"no-referrer",
    b"cross-origin-opener-policy": b"same-origin",
    b"permissions-policy": b"camera=(), microphone=(), geolocation=()",
}
CSP = (b"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
       b"img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")


class CorrelationAndHeaders:
    """Pure ASGI middleware (safe for streaming): request ID + security headers on every response."""

    def __init__(self, app, csp: bool) -> None:
        self.app, self.csp = app, csp

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        corr_id = new_corr_id()
        scope.setdefault("state", {})["corr_id"] = corr_id
        is_api = scope["path"].startswith("/api/")

        async def _send(message):
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                headers.append((b"x-correlation-id", corr_id.encode()))
                headers.extend(SECURITY_HEADERS.items())
                if is_api:
                    headers.append((b"cache-control", b"no-store"))
                elif self.csp:
                    headers.append((b"content-security-policy", CSP))
                message["headers"] = headers
            await send(message)

        await self.app(scope, receive, _send)


class SPAFiles(StaticFiles):
    """Static files with a single-page-app fallback to index.html."""

    async def get_response(self, path, scope):
        try:
            return await super().get_response(path, scope)
        except StarletteHTTPException as exc:
            if exc.status_code == 404:
                return await super().get_response("index.html", scope)
            raise


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or load_settings()
    rt = build_runtime(settings)

    @contextlib.asynccontextmanager
    async def lifespan(app: FastAPI):
        rt.hub.bind_loop(asyncio.get_running_loop())
        generated: dict[str, str] = {}
        if settings.demo_seed:
            generated = seed_all(rt.store, settings)
        rt.bus.start()
        if generated and not settings.quiet:
            print("\n  Officer demo credentials (generated for this run, shown once):", flush=True)
            for oid, pw in generated.items():
                print(f"    {oid} / {pw}", flush=True)
            print(flush=True)
        yield
        rt.bus.stop()

    app = FastAPI(title="PhishTrace v2", version=__version__, lifespan=lifespan,
                  docs_url="/api/docs" if settings.app_env != "production" else None,
                  redoc_url=None, openapi_url="/api/openapi.json" if settings.app_env != "production" else None)
    app.state.rt = rt
    app.add_middleware(CORSMiddleware, allow_origins=list(settings.allowed_origins),
                       allow_methods=["GET", "POST"], allow_headers=["Content-Type", "Authorization"],
                       expose_headers=["X-Correlation-ID"])
    app.add_middleware(CorrelationAndHeaders, csp=settings.serve_frontend)

    @app.exception_handler(ApiError)
    async def api_error(request: Request, exc: ApiError):
        return JSONResponse(status_code=exc.status, content={
            "detail": exc.detail, "correlation_id": request.state.corr_id, **exc.extra})

    @app.exception_handler(RequestValidationError)
    async def validation_handler(request: Request, exc: RequestValidationError):
        """Report WHICH fields failed, never their values, and leave an audit record."""
        fields = sorted({safe(".".join(str(p) for p in e["loc"][1:]) or "body") for e in exc.errors()})
        rt.audit.log(request.state.corr_id, "REQUEST_VALIDATION", "INVALID_INPUT",
                     ip=client_ip(request), path=request.url.path, fields=",".join(fields))
        return JSONResponse(status_code=422, content={
            "detail": "Invalid request", "fields": fields, "correlation_id": request.state.corr_id})

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException):
        return JSONResponse(status_code=exc.status_code, content={
            "detail": "Not found" if exc.status_code == 404 else "Request failed",
            "correlation_id": getattr(request.state, "corr_id", "req-unknown")})

    @app.exception_handler(Exception)
    async def safe_exception_handler(request: Request, exc: Exception):
        corr_id = getattr(request.state, "corr_id", new_corr_id())
        rt.audit.log(corr_id, "UNEXPECTED_ERROR", "SAFE_HANDLED", path=request.url.path,
                     error=type(exc).__name__)
        return JSONResponse(status_code=500, content={"detail": "Internal processing error",
                                                      "correlation_id": corr_id})

    @app.get("/api/v1/health", tags=["meta"])
    def health():
        return {"status": "ok", "version": __version__}

    app.include_router(auth.router)
    app.include_router(officer.router)
    if settings.enable_lab:
        app.include_router(lab.router)

    if settings.serve_frontend:
        portal, console = (settings.frontend_dir / "apps" / n / "dist" for n in ("portal", "console"))
        if console.is_dir():
            app.mount("/console", SPAFiles(directory=console, html=True), name="console")
        if portal.is_dir():
            app.mount("/", SPAFiles(directory=portal, html=True), name="portal")
    return app

