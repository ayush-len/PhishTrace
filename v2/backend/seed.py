"""Seed the Floci Firestore emulator:  python seed.py   (run from backend/ with the venv active).

Creates/reset the synthetic students and the two SOC officers. Officer passwords come from
SEED_LEAD_PASSWORD / SEED_ANALYST_PASSWORD (.env); if unset, random ones are generated and printed once.
"""
import os
import sys

os.environ.setdefault("STORE_BACKEND", "firestore")

from app.config import load_settings  # noqa: E402
from app.seeding import seed_all  # noqa: E402
from app.stores import build_store  # noqa: E402

settings = load_settings().with_(store_backend="firestore")
store = build_store(settings)
if not store.ping():
    sys.exit("Cannot reach Firestore. Is Floci running on " + settings.emulator_host + "?")
for coll in ("alerts", "audit", "sessions"):
    store.clear(coll)
generated = seed_all(store, settings)
print("Seeded 5 synthetic students and 2 officers in", settings.project_id)
for oid, pw in generated.items():
    print(f"  {oid} / {pw}   (generated, shown once)")
