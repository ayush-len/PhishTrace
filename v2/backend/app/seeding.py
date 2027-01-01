"""Synthetic demo data. Student passwords are public synthetic values (see README);
officer passwords come from the environment or are generated randomly and printed once."""
from __future__ import annotations

import os
import secrets

from .audit import now_iso
from .config import Settings
from .security import make_credential
from .stores import Store

DEMO_USERS = [
    ("synthetic_student_01", "Maya Rao", "Computer Science", "demo_password_123"),
    ("synthetic_student_02", "Leo Fernandes", "Mechanical Engineering", "safe_password_456"),
    ("synthetic_student_03", "Nisha Kapoor", "Law", "demo_password_789"),
    ("synthetic_student_04", "Omar Haddad", "Biology", "demo_password_012"),
    ("synthetic_student_05", "Ivy Chen", "Finance", "demo_password_345"),
]

DEMO_OFFICERS = [
    ("officer_lead", "Riya Sen", "lead", "SEED_LEAD_PASSWORD"),
    ("officer_analyst", "Dev Malhotra", "analyst", "SEED_ANALYST_PASSWORD"),
]


def seed_users(store: Store, settings: Settings) -> None:
    for uid, name, dept, password in DEMO_USERS:
        store.set("users", uid, {
            "display_name": name, "department": dept, "account_status": "ACTIVE",
            "fail_count": 0, "risk_score": 0, "created_at": now_iso(),
            "last_login_at": None, "last_failed_at": None, "quarantined_at": None,
            **make_credential(password, settings.pbkdf2_rounds)})


def seed_officers(store: Store, settings: Settings) -> dict[str, str]:
    """Returns {officer_id: password} for the ones whose password was generated."""
    generated: dict[str, str] = {}
    for oid, name, role, env_name in DEMO_OFFICERS:
        password = os.environ.get(env_name)
        if not password:
            password = "Off-" + secrets.token_urlsafe(9)
            generated[oid] = password
        if len(password) < 12:
            raise RuntimeError(f"{env_name} must be at least 12 characters")
        store.set("officers", oid, {
            "display_name": name, "role": role, "account_status": "ACTIVE", "fail_count": 0,
            "risk_score": 0, "created_at": now_iso(), "last_login_at": None,
            **make_credential(password, settings.pbkdf2_rounds)})
    return generated


def seed_all(store: Store, settings: Settings) -> dict[str, str]:
    seed_users(store, settings)
    return seed_officers(store, settings)


def reset_lab(store: Store, settings: Settings) -> None:
    """Back to a clean demo state. Officers and their sessions are kept."""
    for coll in ("alerts", "audit"):
        store.clear(coll)
    for row in store.list("sessions"):
        if row.get("subject_type") == "user":
            store.delete("sessions", row["_id"])
    seed_users(store, settings)
