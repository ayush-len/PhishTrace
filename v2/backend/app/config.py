"""Settings. Everything comes from environment variables (optionally a git-ignored .env)."""
from __future__ import annotations

import os
from dataclasses import dataclass, field, replace
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")


def _bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    app_env: str = "development"            # development | production
    store_backend: str = "memory"           # memory | firestore
    alert_backend: str = "local"            # local | pubsub
    emulator_host: str = "localhost:4588"   # Floci
    project_id: str = "phishtrace-sandbox-team2"
    topic_id: str = "security-alerts"
    listener_subscription: str = "security-alerts-sub"   # used by alert_listener.py
    console_subscription: str = "soc-console-sub"        # used by the SOC console backend

    max_fails: int = 5
    pbkdf2_rounds: int = 200_000
    user_session_ttl: int = 30 * 60
    officer_session_ttl: int = 8 * 60 * 60

    enable_lab: bool = False                 # attack lab + self-verification (demo only)
    demo_seed: bool = True                   # seed synthetic accounts on start-up
    serve_frontend: bool = True
    frontend_dir: Path = ROOT / "frontend"
    allowed_origins: tuple[str, ...] = (
        "http://localhost:5173", "http://127.0.0.1:5173",
        "http://localhost:5174", "http://127.0.0.1:5174",
    )
    audit_file: Path | None = ROOT / "audit.log.jsonl"
    quiet: bool = False                      # suppress console audit lines (tests)

    unlock_requests_per_minute: int = 5

    def with_(self, **changes) -> "Settings":
        return replace(self, **changes)


def load_settings() -> Settings:
    env = os.environ.get("APP_ENV", "development")
    store = os.environ.get("STORE_BACKEND", "memory")
    alerts = os.environ.get("ALERT_BACKEND", "pubsub" if store == "firestore" else "local")
    origins = tuple(o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "").split(",") if o.strip())
    s = Settings(
        app_env=env,
        store_backend=store,
        alert_backend=alerts,
        emulator_host=os.environ.get("EMULATOR_HOST", "localhost:4588"),
        enable_lab=_bool("ENABLE_LAB", env != "production"),
        demo_seed=_bool("DEMO_SEED", store == "memory"),
        serve_frontend=_bool("SERVE_FRONTEND", True),
    )
    if origins:
        s = s.with_(allowed_origins=origins)
    if env == "production" and s.enable_lab:
        raise RuntimeError("ENABLE_LAB must be off when APP_ENV=production")
    return s
