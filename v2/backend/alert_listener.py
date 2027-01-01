"""Optional second consumer: prints every alert from the 'security-alerts-sub' subscription.
Shows that the SOC console is just one subscriber to the same Pub/Sub topic."""
import os
import time

os.environ.setdefault("PUBSUB_EMULATOR_HOST", "localhost:4588")
from google.api_core.exceptions import AlreadyExists  # noqa: E402
from google.cloud import pubsub_v1  # noqa: E402

from app.config import Settings  # noqa: E402

s = Settings()
sub = pubsub_v1.SubscriberClient()
topic = pubsub_v1.PublisherClient().topic_path(s.project_id, s.topic_id)
path = sub.subscription_path(s.project_id, s.listener_subscription)
try:
    sub.create_subscription(name=path, topic=topic)
except AlreadyExists:
    pass


def cb(m):
    print("[ALERT RECEIVED]", m.data.decode("utf-8"), flush=True)
    m.ack()


print(f"Listening on {path} (Ctrl+C to stop)...")
future = sub.subscribe(path, callback=cb)
try:
    while True:
        time.sleep(1)
except KeyboardInterrupt:
    future.cancel()
