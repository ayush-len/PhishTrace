from __future__ import annotations

from google.api_core.exceptions import NotFound
from google.cloud import firestore
from google.cloud.firestore_v1.base_query import FieldFilter

from .base import StoreNotFound


class FirestoreStore:
    name = "firestore"

    def __init__(self, project_id: str) -> None:
        self.db = firestore.Client(project=project_id)

    def get(self, coll, doc_id):
        snap = self.db.collection(coll).document(doc_id).get()
        return snap.to_dict() if snap.exists else None

    def set(self, coll, doc_id, data):
        self.db.collection(coll).document(doc_id).set(data)

    def update(self, coll, doc_id, fields):
        try:
            self.db.collection(coll).document(doc_id).update(fields)
        except NotFound as exc:
            raise StoreNotFound(f"{coll}/{doc_id}") from exc

    def increment(self, coll, doc_id, field, by=1):
        ref = self.db.collection(coll).document(doc_id)
        try:
            ref.update({field: firestore.Increment(by)})   # atomic on the server
        except NotFound as exc:
            raise StoreNotFound(f"{coll}/{doc_id}") from exc
        return int(ref.get().to_dict().get(field, 0))

    def delete(self, coll, doc_id):
        self.db.collection(coll).document(doc_id).delete()

    def list(self, coll, *, order_by=None, descending=False, limit=None):
        q = self.db.collection(coll)
        if order_by:
            q = q.order_by(order_by, direction=firestore.Query.DESCENDING if descending
                           else firestore.Query.ASCENDING)
        if limit:
            q = q.limit(limit)
        return [{"_id": s.id, **s.to_dict()} for s in q.stream()]

    def query_eq(self, coll, field, value, limit=None):
        q = self.db.collection(coll).where(filter=FieldFilter(field, "==", value))
        if limit:
            q = q.limit(limit)
        return [{"_id": s.id, **s.to_dict()} for s in q.stream()]

    def clear(self, coll):
        for snap in self.db.collection(coll).stream():
            snap.reference.delete()

    def ping(self):
        try:
            self.db.collection("_health").document("ping").set({"ok": True})
            return True
        except Exception:  # noqa: BLE001
            return False
