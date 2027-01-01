"""Audit trail: console line + JSONL file + store + live stream. Passwords never reach here."""
from __future__ import annotations

import datetime
import json
import threading
import uuid
from typing import Any

from .config import Settings
from .realtime import EventHub
from .security import clean_text, safe
from .stores import Store


def now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def _plain(value: Any) -> Any:
    if isinstance(value, (int, float, bool)) or value is None:
        return value
    return clean_text(str(value), 200)


class Audit:
    def __init__(self, settings: Settings, store: Store, hub: EventHub) -> None:
        self.settings = settings
        self.store = store
        self.hub = hub
        self._file_lock = threading.Lock()

    def log(self, corr_id: str, event: str, outcome: str, user_id: str | None = None,
            ip: str | None = None, actor: str | None = None, **extra: Any) -> dict:
        record = {
            "ts": now_iso(), "corr_id": corr_id, "event": event, "outcome": outcome,
            "user_id": safe(user_id) if user_id is not None else None,
            "actor": safe(actor) if actor is not None else None,
            "ip": ip, **{k: _plain(v) for k, v in extra.items()},
        }
        if not self.settings.quiet:
            parts = [f"[{record['ts']}]", f"corr_id={corr_id}"]
            if record["user_id"]:
                parts.append(f"user_id={record['user_id']}")
            if record["actor"]:
                parts.append(f"actor={record['actor']}")
            if ip:
                parts.append(f"ip={ip}")
            parts += [f"event={event}", f"outcome={outcome}"]
            parts += [f"{k}={record[k]}" for k in extra]
            print(" ".join(parts), flush=True)
        if self.settings.audit_file:
            try:
                with self._file_lock, self.settings.audit_file.open("a", encoding="utf-8") as fh:
                    fh.write(json.dumps(record) + "\n")
            except OSError:
                pass
        try:
            self.store.set("audit", f"{record['ts']}-{uuid.uuid4().hex[:6]}", record)
        except Exception:  # noqa: BLE001  the audit path must never break a request
            pass
        self.hub.publish("audit", record)
        return record
