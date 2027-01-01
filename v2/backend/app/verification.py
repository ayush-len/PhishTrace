"""Live T01-T08 self-test. Drives the real HTTP API (in-process) with throw-away accounts,
then checks the stored evidence. Mirrors the project's verification matrix."""
from __future__ import annotations

import asyncio
import datetime
import json
import secrets

import httpx

from .audit import now_iso
from .runtime import Runtime
from .security import make_credential

TESTS = [
    ("T01", "Normal login", "A legitimate sign-in succeeds, resets the counter and raises no alert."),
    ("T02", "Fifth failure quarantines", "Four generic 401s, then HTTP 403 and QUARANTINED; even the right password is refused."),
    ("T03", "Alert published and received", "Exactly one alert reaches the SOC pipeline and matches the audit record."),
    ("T04", "Containment is per account", "A different user can still sign in while the attacked account is locked."),
    ("T05", "Audit trail is traceable", "Every response correlation ID, including a rejected request, exists in the audit log."),
    ("T06", "Safe error handling", "A forced crash returns a generic 500 with a correlation ID and no internals."),
    ("T07", "No secrets in evidence", "No password appears in any response, audit record, alert or session record."),
    ("T08", "Repeatable", "The whole set was run twice with identical outcomes."),
]


async def _one_run(app, rt: Runtime) -> dict[str, tuple[bool, str]]:
    s = rt.settings
    tag = secrets.token_hex(3)
    victim, bystander = f"verify_victim_{tag}", f"verify_bystander_{tag}"
    pw_v, pw_b = "V-" + secrets.token_urlsafe(12), "B-" + secrets.token_urlsafe(12)
    wrong = ["W1-" + secrets.token_urlsafe(8) for _ in range(5)]
    for uid, pw in ((victim, pw_v), (bystander, pw_b)):
        rt.store.set("users", uid, {
            "display_name": uid, "department": "Self-test", "account_status": "ACTIVE", "fail_count": 0,
            "risk_score": 0, "created_at": now_iso(), "last_login_at": None, "last_failed_at": None,
            "quarantined_at": None, **make_credential(pw, s.pbkdf2_rounds)})

    out: dict[str, tuple[bool, str]] = {}
    bodies: list[str] = []
    corrs: list[str] = []

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app, raise_app_exceptions=False),
                                 base_url="http://selftest.local") as c:
        async def login(u, p):
            r = await c.post("/api/v1/auth/login", json={"username": u, "password": p})
            bodies.append(r.text)
            corrs.append(r.json().get("correlation_id", ""))
            return r

        # T01
        r = await login(bystander, pw_b)
        d = rt.store.get("users", bystander)
        alerts_b = rt.store.query_eq("alerts", "user_id", bystander)
        ok = r.status_code == 200 and "session_token" in r.json() and d["fail_count"] == 0 and not alerts_b
        out["T01"] = (ok, f"HTTP {r.status_code}, fail_count={d['fail_count']}, alerts={len(alerts_b)}")

        # T02
        codes, details = [], set()
        for w in wrong[:4]:
            r = await login(victim, w)
            codes.append(r.status_code)
            details.add(r.json().get("detail"))
        r5 = await login(victim, wrong[4])
        r6 = await login(victim, pw_v)
        d = rt.store.get("users", victim)
        ok = (codes == [401] * 4 and details == {"Invalid username or password"} and r5.status_code == 403
              and d["account_status"] == "QUARANTINED" and d["risk_score"] == 85 and r6.status_code == 403)
        out["T02"] = (ok, f"codes={codes + [r5.status_code, r6.status_code]}, status={d['account_status']}, risk={d['risk_score']}")

        # T03 (the alert travels through the real bus, so allow a moment)
        found = []
        for _ in range(40):
            found = [a for a in rt.store.query_eq("alerts", "user_id", victim) if a["kind"] == "BRUTE_FORCE"]
            if found:
                break
            await asyncio.sleep(0.1)
        audit_alert = [a for a in rt.store.list("audit", order_by="ts", descending=True, limit=500)
                       if a.get("user_id") == victim and a.get("outcome") == "QUARANTINED"]
        ok = len(found) == 1 and bool(audit_alert) and audit_alert[0].get("alert_id") == found[0]["alert_id"]
        out["T03"] = (ok, f"alerts={len(found)}, ids_match={bool(found) and bool(audit_alert) and audit_alert[0].get('alert_id') == found[0]['alert_id']}")

        # T04
        r = await login(bystander, pw_b)
        d = rt.store.get("users", bystander)
        out["T04"] = (r.status_code == 200 and d["account_status"] == "ACTIVE",
                      f"bystander HTTP {r.status_code}, status={d['account_status']}")

        # T05 (a rejected request must be traceable too)
        rej = await c.post("/api/v1/auth/login", json={"username": victim, "password": "x", "success": True})
        bodies.append(rej.text)
        rj = rej.json()
        corrs.append(rj.get("correlation_id", ""))
        rows = rt.store.list("audit", order_by="ts", descending=True, limit=3000)
        known = {x.get("corr_id") for x in rows}
        missing = [x for x in corrs if x not in known]
        rejected_ok = rej.status_code == 422 and rj.get("fields") == ["success"] and "True" not in rej.text
        out["T05"] = (not missing and rejected_ok,
                      f"{len(corrs)} correlation IDs checked, missing={len(missing)}, 422 lists field names only={rejected_ok}")

        # T06
        crash = await c.get("/api/v1/lab/crash")
        bodies.append(crash.text)
        cj = crash.json()
        rows = rt.store.list("audit", order_by="ts", descending=True, limit=500)
        logged = any(x.get("corr_id") == cj.get("correlation_id") and x.get("event") == "UNEXPECTED_ERROR"
                     for x in rows)
        clean = all(w not in crash.text for w in ("Traceback", "RuntimeError", "synthetic"))
        out["T06"] = (crash.status_code == 500 and clean and logged,
                      f"HTTP {crash.status_code}, body clean={clean}, logged={logged}")

        # T07 (evidence scan)
        corpus = json.dumps([x for x in rt.store.list("audit", limit=5000)], default=str)
        corpus += json.dumps(rt.store.list("alerts"), default=str)
        corpus += "".join(bodies)
        corpus += json.dumps([x for x in rt.store.list("sessions")], default=str)
        secrets_used = [pw_v, pw_b, *wrong]
        leaks = [p for p in secrets_used if p in corpus]
        out["T07"] = (not leaks, f"{len(secrets_used)} passwords searched in audit, alerts, sessions and responses; leaks={len(leaks)}")

    # clean up the throw-away data (audit records stay as evidence)
    for uid in (victim, bystander):
        rt.store.delete("users", uid)
        for sess in rt.store.query_eq("sessions", "subject_key", f"user:{uid}"):
            rt.store.delete("sessions", sess["_id"])
        for a in rt.store.query_eq("alerts", "user_id", uid):
            rt.store.delete("alerts", a["_id"])
    return out


async def run_verification(app, rt: Runtime) -> dict:
    first = await _one_run(app, rt)
    second = await _one_run(app, rt)
    results = []
    for tid, name, desc in TESTS[:-1]:
        ok, detail = second[tid]
        results.append({"id": tid, "name": name, "description": desc, "passed": ok, "detail": detail})
    same = {k: v[0] for k, v in first.items()} == {k: v[0] for k, v in second.items()}
    all_pass = all(r["passed"] for r in results) and all(v[0] for v in first.values())
    tid, name, desc = TESTS[-1]
    results.append({"id": tid, "name": name, "description": desc, "passed": same and all_pass,
                    "detail": f"run 1 and run 2 identical={same}, all passed={all_pass}"})
    rt.audit.log("req-selftest", "SELF_TEST", "COMPLETED", passed=sum(r["passed"] for r in results),
                 total=len(results))
    return {"ran_at": now_iso(), "runs": 2, "passed": sum(r["passed"] for r in results),
            "total": len(results), "results": results}
