from __future__ import annotations

import copy
import threading
from typing import Any

from .base import StoreNotFound


class MemoryStore:
    name = "memory"

    def __init__(self) -> None:
        self._data: dict[str, dict[str, dict]] = {}
        self._lock = threading.RLock()

    def get(self, coll, doc_id):
        with self._lock:
            doc = self._data.get(coll, {}).get(doc_id)
            return copy.deepcopy(doc) if doc is not None else None

    def set(self, coll, doc_id, data):
        with self._lock:
            self._data.setdefault(coll, {})[doc_id] = copy.deepcopy(data)

    def update(self, coll, doc_id, fields):
        with self._lock:
            doc = self._data.get(coll, {}).get(doc_id)
            if doc is None:
                raise StoreNotFound(f"{coll}/{doc_id}")
            doc.update(copy.deepcopy(fields))

    def increment(self, coll, doc_id, field, by=1):
        with self._lock:
            doc = self._data.get(coll, {}).get(doc_id)
            if doc is None:
                raise StoreNotFound(f"{coll}/{doc_id}")
            doc[field] = int(doc.get(field, 0)) + by
            return doc[field]

    def delete(self, coll, doc_id):
        with self._lock:
            self._data.get(coll, {}).pop(doc_id, None)

    def list(self, coll, *, order_by=None, descending=False, limit=None):
        with self._lock:
            rows = [{"_id": k, **copy.deepcopy(v)} for k, v in self._data.get(coll, {}).items()]
        if order_by:
            rows.sort(key=lambda r: (r.get(order_by) is None, r.get(order_by)), reverse=descending)
        return rows[:limit] if limit else rows

    def query_eq(self, coll, field, value: Any, limit=None):
        with self._lock:
            rows = [{"_id": k, **copy.deepcopy(v)} for k, v in self._data.get(coll, {}).items()
                    if v.get(field) == value]
        return rows[:limit] if limit else rows

    def clear(self, coll):
        with self._lock:
            self._data.pop(coll, None)

    def ping(self):
        return True
