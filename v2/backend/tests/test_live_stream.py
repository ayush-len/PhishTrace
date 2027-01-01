"""Real uvicorn server + real HTTP streaming: the SOC console must see events as they happen."""
import json
import socket
import threading
import time

import httpx
import pytest
import uvicorn

from app.main import create_app

from .conftest import LEAD, make_settings


@pytest.fixture()
def live():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
    server = uvicorn.Server(uvicorn.Config(create_app(make_settings()), host="127.0.0.1", port=port,
                                           log_level="error"))
    t = threading.Thread(target=server.run, daemon=True)
    t.start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.05)
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True
    t.join(timeout=5)


def read_events(resp, want, timeout=8):
    got, ev, deadline = [], {}, time.time() + timeout
    for line in resp.iter_lines():
        if line.startswith("event:"):
            ev["type"] = line[6:].strip()
        elif line.startswith("data:"):
            ev["data"] = json.loads(line[5:])
        elif line == "" and ev:
            got.append(ev); ev = {}
            if want(got):
                return got
        if time.time() > deadline:
            break
    return got


def test_stream_requires_auth(live):
    assert httpx.get(f"{live}/api/v1/officer/stream").status_code == 401


def test_stream_delivers_audit_account_and_alert_events_live(live):
    tok = httpx.post(f"{live}/api/v1/officer/auth/login",
                     json={"username": LEAD[0], "password": LEAD[1]}).json()["session_token"]
    with httpx.stream("GET", f"{live}/api/v1/officer/stream", headers={"Authorization": f"Bearer {tok}"},
                      timeout=15) as resp:
        assert resp.status_code == 200 and resp.headers["content-type"].startswith("text/event-stream")
        events = []

        def attack():
            time.sleep(0.5)
            for i in range(5):
                httpx.post(f"{live}/api/v1/auth/login",
                           json={"username": "synthetic_student_03", "password": f"wrong-{i}"})
        threading.Thread(target=attack, daemon=True).start()
        events = read_events(resp, lambda g: any(e["type"] == "alert" for e in g))
    types = [e["type"] for e in events]
    assert types[0] == "hello" and "audit" in types and "account" in types and "alert" in types
    alert = [e for e in events if e["type"] == "alert"][0]["data"]
    assert alert["user_id"] == "synthetic_student_03" and alert["status"] == "OPEN"
    assert "password" not in json.dumps(events)


def test_stream_ends_when_officer_logs_out(live):
    tok = httpx.post(f"{live}/api/v1/officer/auth/login",
                     json={"username": LEAD[0], "password": LEAD[1]}).json()["session_token"]
    h = {"Authorization": f"Bearer {tok}"}
    with httpx.stream("GET", f"{live}/api/v1/officer/stream", headers=h, timeout=40) as resp:
        threading.Timer(0.5, lambda: httpx.post(f"{live}/api/v1/officer/auth/logout", headers=h)).start()
        events = read_events(resp, lambda g: any(e["type"] == "bye" for e in g), timeout=35)
    assert any(e["type"] == "bye" for e in events)
