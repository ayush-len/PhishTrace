"""T01-T08 equivalents for the user-facing gateway."""
import re

from app.config import Settings

from .conftest import STUDENT1, STUDENT2, brute_force, officer_login, post_login


def test_t01_normal_login_resets_counter_and_raises_no_alert(client):
    brute_force(client, STUDENT1[0], 3)
    r = post_login(client, *STUDENT1)
    assert r.status_code == 200 and r.json()["decision"] == "ALLOW"
    assert "session_token" in r.json()
    assert client.app_ref.state.rt.store.get("users", STUDENT1[0])["fail_count"] == 0
    assert client.app_ref.state.rt.store.list("alerts") == []


def test_t02_fifth_failure_quarantines_and_right_password_is_refused(client):
    rs = brute_force(client, STUDENT1[0], 5)
    assert [r.status_code for r in rs] == [401, 401, 401, 401, 403]
    assert rs[4].json()["account_status"] == "QUARANTINED" and rs[4].json()["risk_score"] == 85
    assert post_login(client, *STUDENT1).status_code == 403


def test_t02b_wrong_password_and_unknown_user_are_byte_identical(client):
    wrong = post_login(client, STUDENT1[0], "nope").json()
    ghost = post_login(client, "no_such_user", "nope").json()
    wrong.pop("correlation_id"), ghost.pop("correlation_id")
    assert wrong == ghost == {"decision": "DENY", "detail": "Invalid username or password"}


def test_t03_exactly_one_alert_matches_the_audit_record(client):
    brute_force(client, STUDENT1[0], 8)          # extra attempts after the lock must not re-alert
    rt = client.app_ref.state.rt
    alerts = rt.store.list("alerts")
    assert len(alerts) == 1 and alerts[0]["user_id"] == STUDENT1[0] and alerts[0]["status"] == "OPEN"
    rec = [a for a in rt.store.list("audit") if a["outcome"] == "QUARANTINED"][0]
    assert rec["alert_id"] == alerts[0]["alert_id"]


def test_t04_containment_is_per_account(client):
    brute_force(client, STUDENT1[0], 5)
    assert post_login(client, *STUDENT2).status_code == 200


def test_t05_every_response_is_traceable_in_the_audit_log(client):
    rs = brute_force(client, STUDENT1[0], 5) + [post_login(client, *STUDENT2),
                                               post_login(client, "ghost", "x")]
    known = {a["corr_id"] for a in client.app_ref.state.rt.store.list("audit")}
    for r in rs:
        assert r.json()["correlation_id"] in known
        assert r.headers["x-correlation-id"] == r.json()["correlation_id"]
        assert re.fullmatch(r"req-[0-9a-f]{6}", r.json()["correlation_id"])


def test_t06_forced_error_is_a_safe_500(client):
    r = client.get("/api/v1/lab/crash")
    assert r.status_code == 500 and set(r.json()) == {"detail", "correlation_id"}
    assert "synthetic" not in r.text and "Traceback" not in r.text
    assert any(a["event"] == "UNEXPECTED_ERROR" and a["corr_id"] == r.json()["correlation_id"]
               for a in client.app_ref.state.rt.store.list("audit"))


def test_t07_no_password_in_responses_audit_alerts_or_sessions(client):
    secret = "Sup3r-Secret-Canary-9"
    texts = [post_login(client, STUDENT1[0], secret).text for _ in range(5)]
    texts.append(post_login(client, STUDENT2[0], STUDENT2[1]).text)
    texts.append(post_login(client, secret, secret).text)     # password typed into the username box
    rt = client.app_ref.state.rt
    blob = "".join(texts) + str(rt.store.list("audit")) + str(rt.store.list("alerts")) + \
        str(rt.store.list("sessions")) + STUDENT1[1] + ""
    assert secret not in blob.replace(STUDENT1[1], "")
    assert STUDENT2[1] not in str(rt.store.list("audit")) + str(rt.store.list("sessions"))


def test_extra_fields_are_rejected_with_field_names_only(client):
    r = post_login(client, STUDENT1[0], "x", success=True)
    assert r.status_code == 422 and r.json()["fields"] == ["success"] and "True" not in r.text
    r = post_login(client, STUDENT1[0], "x", role="admin")
    assert r.status_code == 422 and r.json()["fields"] == ["role"]


def test_password_storage_is_salted_pbkdf2(client):
    u = client.app_ref.state.rt.store.get("users", STUDENT1[0])
    assert len(u["password_salt"]) == 32 and len(u["password_hash"]) == 64
    assert "password" not in {k for k in u if k not in {"password_salt", "password_hash", "password_rounds"}}
    assert Settings().pbkdf2_rounds == 200_000


def test_user_session_expires_and_logout_revokes(client):
    tok = post_login(client, *STUDENT1).json()["session_token"]
    h = {"Authorization": f"Bearer {tok}"}
    assert client.get("/api/v1/me", headers=h).status_code == 200
    assert client.post("/api/v1/auth/logout", headers=h).status_code == 200
    assert client.get("/api/v1/me", headers=h).status_code == 401

    tok = post_login(client, *STUDENT1).json()["session_token"]
    store = client.app_ref.state.rt.store
    for s in store.list("sessions"):
        store.update("sessions", s["_id"], {"expires_at": 1.0})     # force expiry
    assert client.get("/api/v1/me", headers={"Authorization": f"Bearer {tok}"}).status_code == 401


def test_quarantine_revokes_existing_sessions(client):
    tok = post_login(client, *STUDENT1).json()["session_token"]
    brute_force(client, STUDENT1[0], 5)
    h = {"Authorization": f"Bearer {tok}"}
    r = client.get("/api/v1/me", headers=h)
    assert r.status_code == 403 and r.json()["account_status"] == "QUARANTINED"
    # once an officer restores the account, the OLD session must not come back to life
    off = officer_login(client)
    client.post(f"/api/v1/officer/accounts/{STUDENT1[0]}/unquarantine", headers=off, json={"reason": "verified by phone"})
    assert client.get("/api/v1/me", headers=h).status_code == 401


def test_me_shows_own_recent_activity_only(client):
    brute_force(client, STUDENT1[0], 2)
    tok = post_login(client, *STUDENT1).json()["session_token"]
    post_login(client, *STUDENT2)
    me = client.get("/api/v1/me", headers={"Authorization": f"Bearer {tok}"}).json()
    outcomes = [a["outcome"] for a in me["recent_activity"]]
    assert outcomes.count("FAIL_AUTH") == 2 and "SUCCESS" in outcomes
    assert "password_hash" not in str(me)


def test_unlock_request_is_generic_and_creates_one_case(client):
    brute_force(client, STUDENT1[0], 5)
    a = client.post("/api/v1/auth/unlock-request", json={"username": STUDENT1[0], "message": "It was me"})
    b = client.post("/api/v1/auth/unlock-request", json={"username": "ghost", "message": "hi"})
    c2 = client.post("/api/v1/auth/unlock-request", json={"username": STUDENT2[0], "message": "hi"})
    assert a.status_code == b.status_code == c2.status_code == 202
    assert a.json()["detail"] == b.json()["detail"] == c2.json()["detail"]
    client.post("/api/v1/auth/unlock-request", json={"username": STUDENT1[0], "message": "again"})
    kinds = [x["kind"] for x in client.app_ref.state.rt.store.list("alerts")]
    assert kinds.count("UNLOCK_REQUEST") == 1 and kinds.count("BRUTE_FORCE") == 1


def test_unlock_request_is_rate_limited(client):
    codes = [client.post("/api/v1/auth/unlock-request",
                         json={"username": "ghost", "message": ""}).status_code for _ in range(8)]
    assert set(codes) == {202}
    limited = [a for a in client.app_ref.state.rt.store.list("audit") if a["outcome"] == "RATE_LIMITED"]
    assert limited
