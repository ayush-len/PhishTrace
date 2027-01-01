import pytest

from .conftest import ANALYST, LEAD, STUDENT1, STUDENT2, brute_force, officer_login, post_login

OFFICER_GETS = ["/api/v1/officer/me", "/api/v1/officer/overview", "/api/v1/officer/accounts",
                "/api/v1/officer/accounts/synthetic_student_01", "/api/v1/officer/alerts",
                "/api/v1/officer/audit"]


@pytest.mark.parametrize("path", OFFICER_GETS)
def test_officer_api_requires_an_officer_session(client, path):
    assert client.get(path).status_code == 401
    assert client.get(path, headers={"Authorization": "Bearer nonsense"}).status_code == 401


def test_a_customer_session_is_not_an_officer_session(client):
    tok = post_login(client, *STUDENT1).json()["session_token"]
    for path in OFFICER_GETS:
        assert client.get(path, headers={"Authorization": f"Bearer {tok}"}).status_code == 401


def test_an_officer_session_is_not_a_customer_session(client):
    h = officer_login(client)
    assert client.get("/api/v1/me", headers=h).status_code == 401


def test_officer_login_is_generic_and_locks_after_five_failures(client):
    bad = [client.post("/api/v1/officer/auth/login",
                       json={"username": "officer_lead", "password": f"bad-password-{i}"}) for i in range(5)]
    assert [r.status_code for r in bad] == [401] * 4 + [403]
    ghost = client.post("/api/v1/officer/auth/login", json={"username": "nobody", "password": "x"})
    assert ghost.json()["detail"] == bad[0].json()["detail"]
    r = client.post("/api/v1/officer/auth/login", json={"username": LEAD[0], "password": LEAD[1]})
    assert r.status_code == 403
    alerts = client.app_ref.state.rt.store.list("alerts")
    assert alerts and alerts[0]["subject_type"] == "officer" and alerts[0]["severity"] == "CRITICAL"


def test_accounts_never_expose_credentials(client):
    h = officer_login(client)
    body = client.get("/api/v1/officer/accounts", headers=h).text
    detail = client.get("/api/v1/officer/accounts/synthetic_student_01", headers=h).text
    for text in (body, detail):
        for word in ("password_hash", "password_salt", "session_token", "pbkdf2"):
            assert word not in text
    assert len(client.get("/api/v1/officer/accounts", headers=h).json()["accounts"]) == 5


def test_lead_can_unquarantine_with_reason_and_it_is_audited(client):
    brute_force(client, STUDENT1[0], 5)
    h = officer_login(client)
    short = client.post(f"/api/v1/officer/accounts/{STUDENT1[0]}/unquarantine", headers=h, json={"reason": "no"})
    assert short.status_code == 422
    r = client.post(f"/api/v1/officer/accounts/{STUDENT1[0]}/unquarantine", headers=h,
                    json={"reason": "Identity verified by phone"})
    assert r.status_code == 200 and r.json()["account"]["account_status"] == "ACTIVE"
    assert post_login(client, *STUDENT1).status_code == 200
    rec = [a for a in client.app_ref.state.rt.store.list("audit") if a["event"] == "OFFICER_UNQUARANTINE"]
    assert rec and rec[0]["actor"] == LEAD[0] and rec[0]["reason"] == "Identity verified by phone"
    assert all(a["status"] == "RESOLVED" for a in client.app_ref.state.rt.store.list("alerts"))
    again = client.post(f"/api/v1/officer/accounts/{STUDENT1[0]}/unquarantine", headers=h,
                        json={"reason": "second try"})
    assert again.status_code == 409


def test_analyst_can_read_and_acknowledge_but_not_change_accounts(client):
    brute_force(client, STUDENT1[0], 5)
    h = officer_login(client, ANALYST)
    assert client.get("/api/v1/officer/accounts", headers=h).status_code == 200
    alert = client.get("/api/v1/officer/alerts", headers=h).json()["alerts"][0]
    ack = client.post(f"/api/v1/officer/alerts/{alert['alert_id']}/acknowledge", headers=h)
    assert ack.status_code == 200 and ack.json()["alert"]["status"] == "ACKNOWLEDGED"
    assert ack.json()["alert"]["acknowledged_by"] == ANALYST[0]
    for path, body in ((f"/api/v1/officer/accounts/{STUDENT1[0]}/unquarantine", {"reason": "please unlock"}),
                       (f"/api/v1/officer/accounts/{STUDENT2[0]}/quarantine", {"reason": "suspicious"}),
                       (f"/api/v1/officer/alerts/{alert['alert_id']}/resolve", {"note": "done"}),
                       ("/api/v1/officer/lab/reset", None)):
        r = client.post(path, headers=h, json=body) if body is not None else client.post(path, headers=h)
        assert r.status_code == 403, path
    assert any(a["outcome"] == "DENIED_ROLE" for a in client.app_ref.state.rt.store.list("audit"))


def test_manual_quarantine_revokes_sessions(client):
    tok = post_login(client, *STUDENT2).json()["session_token"]
    h = officer_login(client)
    r = client.post(f"/api/v1/officer/accounts/{STUDENT2[0]}/quarantine", headers=h,
                    json={"reason": "Reported phishing victim"})
    assert r.status_code == 200 and r.json()["account"]["account_status"] == "QUARANTINED"
    assert client.get("/api/v1/me", headers={"Authorization": f"Bearer {tok}"}).status_code == 403
    assert post_login(client, *STUDENT2).status_code == 403


def test_overview_counts_and_series(client):
    brute_force(client, STUDENT1[0], 5)
    post_login(client, *STUDENT2)
    post_login(client, "ghost", "x")
    o = client.get("/api/v1/officer/overview", headers=officer_login(client)).json()
    m = o["metrics"]
    assert m["total_users"] == 5 and m["quarantined_users"] == 1 and m["active_users"] == 4
    assert m["open_alerts"] == 1 and m["failed_logins_15m"] >= 5 and m["successful_logins_15m"] >= 1
    assert len(o["series"]) == 31 and sum(b["failed"] + b["blocked"] for b in o["series"]) >= 6
    assert o["top_targeted_accounts"][0]["user_id"] == STUDENT1[0]
    assert o["pipeline"]["store"]["healthy"] and o["pipeline"]["alert_bus"]["healthy"]


def test_audit_filters_and_corr_trace(client):
    rs = brute_force(client, STUDENT1[0], 5)
    h = officer_login(client)
    cid = rs[4].json()["correlation_id"]
    rows = client.get(f"/api/v1/officer/audit?corr_id={cid}", headers=h).json()["records"]
    assert {r["outcome"] for r in rows} >= {"QUARANTINED", "STORED"}
    by_user = client.get(f"/api/v1/officer/audit?user_id={STUDENT1[0]}&event=LOGIN", headers=h).json()["records"]
    assert len(by_user) == 5 and all(r["user_id"] == STUDENT1[0] for r in by_user)


def test_log_injection_in_free_text_cannot_forge_lines(client):
    brute_force(client, STUDENT1[0], 5)
    h = officer_login(client)
    client.post(f"/api/v1/officer/accounts/{STUDENT1[0]}/unquarantine", headers=h,
                json={"reason": "ok\n[2026] event=LOGIN outcome=SUCCESS user_id=admin"})
    rec = [a for a in client.app_ref.state.rt.store.list("audit") if a["event"] == "OFFICER_UNQUARANTINE"][0]
    assert "\n" not in rec["reason"]


def test_security_headers_and_no_store(client):
    r = client.get("/api/v1/health")
    assert r.headers["x-content-type-options"] == "nosniff" and r.headers["x-frame-options"] == "DENY"
    assert r.headers["cache-control"] == "no-store" and r.headers["x-correlation-id"].startswith("req-")


def test_lab_reset_restores_demo_state(client):
    brute_force(client, STUDENT1[0], 5)
    h = officer_login(client)
    assert client.post("/api/v1/officer/lab/reset", headers=h).status_code == 200
    assert client.app_ref.state.rt.store.get("users", STUDENT1[0])["account_status"] == "ACTIVE"
    assert client.get("/api/v1/officer/overview", headers=h).status_code == 200   # officer session survives
    assert post_login(client, *STUDENT1).status_code == 200


def test_self_verification_matrix_passes_all_eight(client):
    h = officer_login(client)
    r = client.post("/api/v1/officer/lab/verify", headers=h)
    assert r.status_code == 200, r.text
    body = r.json()
    failed = [x for x in body["results"] if not x["passed"]]
    assert body["total"] == 8 and body["passed"] == 8, failed
    users = client.app_ref.state.rt.store.list("users")
    assert not [u for u in users if u["_id"].startswith("verify_")]


def test_lab_is_absent_when_disabled():
    from fastapi.testclient import TestClient

    from app.main import create_app

    from .conftest import make_settings
    with TestClient(create_app(make_settings(enable_lab=False)), raise_server_exceptions=False) as c:
        assert c.get("/api/v1/lab/crash").status_code == 404
        assert c.post("/api/v1/officer/lab/reset").status_code == 404


def test_production_refuses_lab(monkeypatch):
    from app.config import load_settings
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("ENABLE_LAB", "1")
    with pytest.raises(RuntimeError):
        load_settings()
