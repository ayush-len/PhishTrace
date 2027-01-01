import os

import pytest
from fastapi.testclient import TestClient

os.environ["SEED_LEAD_PASSWORD"] = "Lead-Test-Password-1"
os.environ["SEED_ANALYST_PASSWORD"] = "Analyst-Test-Password-1"

from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402

LEAD = ("officer_lead", "Lead-Test-Password-1")
ANALYST = ("officer_analyst", "Analyst-Test-Password-1")
STUDENT1 = ("synthetic_student_01", "demo_password_123")
STUDENT2 = ("synthetic_student_02", "safe_password_456")


def make_settings(**kw) -> Settings:
    base = dict(pbkdf2_rounds=1000, quiet=True, audit_file=None, serve_frontend=False,
                enable_lab=True, demo_seed=True)
    base.update(kw)
    return Settings(**base)


@pytest.fixture()
def client():
    app = create_app(make_settings())
    with TestClient(app, raise_server_exceptions=False) as c:
        c.app_ref = app
        yield c


def post_login(c, user, pw, **extra):
    return c.post("/api/v1/auth/login", json={"username": user, "password": pw, **extra})


def officer_login(c, who=LEAD):
    r = c.post("/api/v1/officer/auth/login", json={"username": who[0], "password": who[1]})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['session_token']}"}


def brute_force(c, user, n=5):
    return [post_login(c, user, f"wrong-{i}") for i in range(n)]
