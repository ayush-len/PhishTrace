"""In-process fan-out of live events to SOC console streams (Server-Sent Events)."""
from __future__ import annotations

import asyncio
import threading
import time
from typing import Any


class EventHub:
    def __init__(self) -> None:
        self._subs: set[asyncio.Queue] = set()
        self._lock = threading.Lock()
        self._loop: asyncio.AbstractEventLoop | None = None
        self._seq = 0

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    @property
    def clients(self) -> int:
        with self._lock:
            return len(self._subs)

    def subscribe(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=500)
        with self._lock:
            self._subs.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue) -> None:
        with self._lock:
            self._subs.discard(q)

    @staticmethod
    def _offer(q: asyncio.Queue, event: dict) -> None:
        if q.full():
            try:
                q.get_nowait()      # drop the oldest rather than block the gateway
            except asyncio.QueueEmpty:
                pass
        q.put_nowait(event)

    def publish(self, type_: str, data: Any) -> None:
        """Safe to call from any thread (the gateway runs in FastAPI's thread pool)."""
        loop = self._loop
        if loop is None or loop.is_closed():
            return
        with self._lock:
            self._seq += 1
            event = {"id": self._seq, "type": type_, "ts": time.time(), "data": data}
            subs = list(self._subs)
        for q in subs:
            try:
                loop.call_soon_threadsafe(self._offer, q, event)
            except RuntimeError:
                pass
