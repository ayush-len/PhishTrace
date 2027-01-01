"""Credential and token primitives. No secret ever leaves this module in clear text."""
from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import uuid


def hash_password(password: str, salt: bytes, rounds: int) -> str:
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, rounds).hex()


def make_credential(password: str, rounds: int) -> dict:
    """Return the fields stored for a user. The password itself is never stored."""
    salt = secrets.token_bytes(16)
    return {
        "password_salt": salt.hex(),
        "password_hash": hash_password(password, salt, rounds),
        "password_rounds": rounds,
    }


def verify_credential(password: str, record: dict) -> bool:
    try:
        salt = bytes.fromhex(record.get("password_salt", ""))
        rounds = int(record.get("password_rounds", 0))
    except (ValueError, TypeError):
        return False
    if rounds <= 0:
        return False
    return hmac.compare_digest(hash_password(password, salt, rounds), record.get("password_hash", ""))


_DUMMY_SALT = secrets.token_bytes(16)


def burn_dummy_hash(password: str, rounds: int) -> None:
    """Spend the same CPU time for unknown users so timing does not reveal who exists."""
    hash_password(password, _DUMMY_SALT, rounds)


def new_token() -> tuple[str, str]:
    """(token handed to the client, SHA-256 hash that is stored)."""
    token = secrets.token_urlsafe(32)
    return token, hash_token(token)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_corr_id() -> str:
    return f"req-{uuid.uuid4().hex[:6]}"


def new_alert_id() -> str:
    return f"alrt-{uuid.uuid4().hex[:6]}"


_SAFE = re.compile(r"[^A-Za-z0-9_.@-]")
_CTRL = re.compile(r"[\x00-\x1f\x7f]")


def safe(value: str | None) -> str:
    """Identifier sanitiser: attacker input can never forge a log line."""
    return _SAFE.sub("?", (value or "")[:64])


def clean_text(value: str | None, limit: int = 200) -> str:
    """Free-text sanitiser for officer reasons / user messages: no control characters."""
    return _CTRL.sub(" ", (value or "")).strip()[:limit]
