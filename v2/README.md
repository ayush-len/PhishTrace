# PhishTrace v2: two dashboards on one self-defending gateway

A **customer portal** (what a student sees) and a **SOC officer console** (what the security team sees),
both real React + TypeScript apps, on top of the FastAPI gateway from the original project.
The browser never decides anything: the server counts failures, scores risk, quarantines, alerts and audits.

```
 Student browser            SOC officer browser
 apps/portal (React)        apps/console (React)
       |  /api/v1/auth/*          |  /api/v1/officer/*  (+ live SSE stream)
       +------------+-------------+
                    v   TRUST BOUNDARY
          FastAPI gateway (backend/app)
   auth + lockout | sessions (TTL) | RBAC | audit | alert pipeline
        |                 |                      |
   Store (Firestore    Alert bus: gateway --publish--> Pub/Sub topic
   or in-memory)        security-alerts --> soc-console-sub --> alert store --> live stream
                                        \-> security-alerts-sub --> alert_listener.py
```

## Run it (2 minutes, no emulator needed)

```bash
cd backend && python -m venv ../.venv && . ../.venv/bin/activate && pip install -r requirements.txt
cd ../frontend && npm install && npm run build
cd ../backend && uvicorn app.main:create_app --factory --port 8000
```
Open **http://localhost:8000/** (student portal) and **http://localhost:8000/console/** (officer console).
Officer passwords are printed once at start-up (or set `SEED_LEAD_PASSWORD` / `SEED_ANALYST_PASSWORD` in `.env`).
Student demo accounts: `synthetic_student_01` / `demo_password_123`, `_02` / `safe_password_456`, `_03` / `demo_password_789`.

Development with hot reload: `npm run dev:portal` (5173) and `npm run dev:console` (5174, open `/console/`); both proxy `/api` to port 8000.
Docker: `docker compose up --build` (memory mode).

### With your Floci emulator (real Firestore + Pub/Sub)
```bash
floci gcp start                                   # localhost:4588
cd backend && cp ../.env.example ../.env          # set STORE_BACKEND=firestore, officer passwords
python seed.py                                    # students + officers
STORE_BACKEND=firestore uvicorn app.main:create_app --factory --port 8000
python alert_listener.py                          # optional second subscriber
```

## What each dashboard does

| Portal (student) | Console (officer) |
| --- | --- |
| Sign in, generic errors only | Separate officer login, 8 h session, 5 failures lock the officer too and raise a CRITICAL alert |
| Session countdown, auto sign-out (30 min) | Overview: KPIs, 30-min activity chart, top sources and targets, pipeline health, live telemetry |
| "Recent security activity" from the server | Alerts: acknowledge (analyst), resolve and restore (lead), trace to the audit log |
| Banner for failed attempts since last visit | Accounts: state, failure meter, risk, drawer with timeline; quarantine/restore with a recorded reason (lead) |
| Locked screen with a reference ID and an unlock request | Audit log: filter by event / user / correlation ID, live tail, JSONL export |
| Session ended automatically if an officer locks the account | Attack lab: 7 one-click attacks from the browser; Verification: live T01 to T08 matrix (lead) |

Roles: `analyst` reads and acknowledges. `lead` also restores, quarantines, resolves, resets and runs the lab.
Every officer action is audited with the officer's ID and reason.

## Security design (what changed from v1)

* **Server decides.** `extra="forbid"` request models; 422 lists field names, never values.
* **No account oracle.** Wrong password and unknown user return byte-identical bodies (v1 leaked `account_status` on wrong password only; found while testing v2), plus a dummy PBKDF2 for timing.
* **Sessions are real.** Random 32-byte tokens, only the SHA-256 is stored, expiry enforced, logout revokes, quarantine revokes and tells the portal why. A restored account does not resurrect old sessions.
* **No shared admin key.** Unlock needs an officer session with the lead role, a written reason and is audited. (This closes the "single shared key" limit from the viva Q&A.)
* **One alert per incident.** Only the failure whose atomic counter equals 5 raises the alert; later in-flight attempts do not duplicate it.
* **Pub/Sub is the pipeline.** The gateway only publishes. The console backend consumes its own subscription, persists the alert once (idempotent by `alert_id`) and pushes it to the browser.
* **Headers.** CSP (self only), `nosniff`, `X-Frame-Options: DENY`, `no-store` on API responses, correlation ID header on everything.
* **Lab is demo-only.** `ENABLE_LAB` is refused when `APP_ENV=production`; the crash route and verification do not exist without it.

## Tests

```bash
cd backend && pytest                 # 39 tests: T01-T08 equivalents, RBAC, sessions, SSE over a real server
cd frontend && npm test && npm run typecheck && npm run build
```
The backend suite was also checked with three deliberate bugs (off-by-one lockout, password leaked into the audit record, account-status field in the 401). Each was caught.
A scripted Chromium run (portal user, attacker, lead, analyst) exercised the whole flow with zero browser console errors.

## Known limits (say these out loud)

* The Firestore and Pub/Sub code paths are written against the real client libraries but were **not run against Floci** in the build environment. Run `python seed.py` and the verification page on your emulator before presenting.
* Lockout is five consecutive failures with no time window and no automatic unlock; anyone who knows a username can lock it (officers can restore).
* Failures are counted per account, not per IP: password spraying is not detected.
* Tokens live in `sessionStorage` (the CSP limits XSS risk); HttpOnly cookies plus CSRF protection would be stronger.
* The audit log is a store collection plus `audit.log.jsonl`; it is not tamper-evident.
* Audit-based views read the most recent 1000 to 2000 records, which is fine for a demo and not for production volume.
