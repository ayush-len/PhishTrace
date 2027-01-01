from __future__ import annotations

import os

from ..config import Settings
from .base import Store, StoreNotFound  # noqa: F401
from .memory import MemoryStore


def build_store(settings: Settings) -> Store:
    if settings.store_backend == "firestore":
        os.environ.setdefault("FIRESTORE_EMULATOR_HOST", settings.emulator_host)
        from .firestore import FirestoreStore
        return FirestoreStore(settings.project_id)
    return MemoryStore()
