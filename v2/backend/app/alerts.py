"""Alert pipeline: gateway --publish--> bus --consume--> alert store + live stream.

`LocalAlertBus` runs the same code path in-process (tests, no emulator needed).
`PubSubAlertBus` uses the real Pub/Sub client against the Floci emulator.
"""
from __future__ import annotations

import json
from typing import Callable

from .audit import Audit, now_iso
from .config import Settings
from .realtime import EventHub
from .stores import Store

Consumer = Callable[[dict], None]


class AlertService:
    """Receives alert payloads from the bus, persists them once, and pushes them live."""

    def __init__(self, store: Store, hub: EventHub, audit: Audit) -> None:
        self.store, self.hub, self.audit = store, hub, audit

    def on_alert(self, payload: dict) -> None:
        alert_id = payload["alert_id"]
        if self.store.get("alerts", alert_id):        # Pub/Sub is at-least-once: de-duplicate
            return
        doc = {
            "alert_id": alert_id, "kind": payload.get("kind", "BRUTE_FORCE"),
            "severity": payload.get("severity", "HIGH"), "rule": payload.get("triggered_rule", ""),
            "subject_type": payload.get("subject_type", "user"), "user_id": payload["user_id"],
            "failed_attempts": payload.get("failed_attempts", 0), "risk_score": payload.get("risk_score", 0),
            "action": payload.get("action", ""), "corr_id": payload.get("corr_id", ""),
            "message": payload.get("message", ""),
            "created_at": payload.get("timestamp", now_iso()), "received_at": now_iso(),
            "status": "OPEN", "acknowledged_by": None, "resolved_by": None, "resolution": None,
        }
        self.store.set("alerts", alert_id, doc)
        self.audit.log(doc["corr_id"] or "req-system", "ALERT_RECEIVED", "STORED",
                       user_id=doc["user_id"], alert_id=alert_id, kind=doc["kind"])
        self.hub.publish("alert", doc)


class LocalAlertBus:
    name = "local"

    def __init__(self, consumer: Consumer) -> None:
        self._consumer = consumer

    def publish(self, payload: dict) -> None:
        self._consumer(json.loads(json.dumps(payload)))

    def start(self) -> None: ...
    def stop(self) -> None: ...
    def ping(self) -> bool:
        return True


class PubSubAlertBus:
    name = "pubsub"

    def __init__(self, settings: Settings, consumer: Consumer, audit: Audit) -> None:
        from google.api_core.exceptions import AlreadyExists
        from google.cloud import pubsub_v1

        self._s, self._consumer, self._audit = settings, consumer, audit
        self._publisher = pubsub_v1.PublisherClient()
        self._subscriber = pubsub_v1.SubscriberClient()
        self._topic = self._publisher.topic_path(settings.project_id, settings.topic_id)
        self._future = None
        try:
            self._publisher.create_topic(name=self._topic)
        except AlreadyExists:
            pass
        for sub in (settings.listener_subscription, settings.console_subscription):
            path = self._subscriber.subscription_path(settings.project_id, sub)
            try:
                self._subscriber.create_subscription(name=path, topic=self._topic)
            except AlreadyExists:
                pass
        self._console_path = self._subscriber.subscription_path(settings.project_id,
                                                                settings.console_subscription)

    def publish(self, payload: dict) -> None:
        future = self._publisher.publish(self._topic, json.dumps(payload).encode("utf-8"))
        corr = payload.get("corr_id", "req-system")

        def _done(f):
            try:
                msg_id = f.result()
                self._audit.log(corr, "ALERT_PUBLISH", "PUBLISHED", user_id=payload.get("user_id"),
                                alert_id=payload.get("alert_id"), msg_id=msg_id)
            except Exception as exc:  # noqa: BLE001
                self._audit.log(corr, "ALERT_PUBLISH", "FAILED", user_id=payload.get("user_id"),
                                alert_id=payload.get("alert_id"), error=type(exc).__name__)
        future.add_done_callback(_done)

    def start(self) -> None:
        def _callback(message):
            try:
                self._consumer(json.loads(message.data.decode("utf-8")))
                message.ack()
            except Exception:  # noqa: BLE001
                message.nack()
        self._future = self._subscriber.subscribe(self._console_path, callback=_callback)

    def stop(self) -> None:
        if self._future is not None:
            self._future.cancel()
        self._subscriber.close()

    def ping(self) -> bool:
        try:
            self._publisher.get_topic(request={"topic": self._topic})
            return True
        except Exception:  # noqa: BLE001
            return False


def build_bus(settings: Settings, consumer: Consumer, audit: Audit):
    if settings.alert_backend == "pubsub":
        import os
        os.environ.setdefault("PUBSUB_EMULATOR_HOST", settings.emulator_host)
        return PubSubAlertBus(settings, consumer, audit)
    return LocalAlertBus(consumer)
