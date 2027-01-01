from __future__ import annotations

from dataclasses import dataclass

from .alerts import AlertService, build_bus
from .audit import Audit
from .config import Settings
from .gateway import Gateway
from .realtime import EventHub
from .stores import Store, build_store


@dataclass
class Runtime:
    settings: Settings
    store: Store
    hub: EventHub
    audit: Audit
    alerts: AlertService
    bus: object
    gateway: Gateway


def build_runtime(settings: Settings) -> Runtime:
    store = build_store(settings)
    hub = EventHub()
    audit = Audit(settings, store, hub)
    alerts = AlertService(store, hub, audit)
    bus = build_bus(settings, alerts.on_alert, audit)
    gateway = Gateway(settings, store, hub, audit, bus, alerts)
    return Runtime(settings, store, hub, audit, alerts, bus, gateway)
