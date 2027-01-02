# PhishTrace — Self-Defending Authentication Gateway & Dual SOC Dashboards

PhishTrace is a cybersecurity authentication gateway and Security Operations Center (SOC) monitoring platform designed to detect, contain, and audit brute-force and account-takeover (ATO) attempts in real time.

The repository preserves the original **v1** baseline (`main.py`, `vulnerable_main.py`, `run_tests.py`, and `evidence/`, also tagged as `v1-submitted`) alongside the upgraded **v2** full-stack system inside `v2/`, which introduces two separate React + TypeScript web applications served by a unified FastAPI security gateway.

## Live Deployment

- **Student Portal:** https://phishtrace-ko69.onrender.com/
- **SOC Officer Console:** https://phishtrace-ko69.onrender.com/console/

> **Note on the Live Demo:** The hosted Render free-tier deployment runs with `STORE_BACKEND=memory` for zero-dependency cloud evaluation. If idle for 15 minutes, the first request takes ~45–60 seconds to wake up and resets state back to the clean seeded baseline. Real Firestore persistence across server restarts and Pub/Sub fan-out are supported locally via the Floci GCP emulator (see setup below).

### Demo Credentials

| Role | Portal | Username | Password | Permissions |
| :--- | :--- | :--- | :--- | :--- |
| **Lead Officer** | `/console/` | `officer_lead` | `LeadOfficer!2027` | Full access: view, acknowledge, resolve, quarantine/restore accounts, Attack Lab, Verification (`T01`–`T08`), Reset |
| **SOC Analyst** | `/console/` | `officer_analyst` | `AnalystSock!2027` | Read-only telemetry and alert acknowledgement (cannot alter account states or run Lab) |
| **Student 1** | `/` | `synthetic_student_01` | `demo_password_123` | Maya Rao (Computer Science) |
| **Student 2** | `/` | `synthetic_student_02` | `safe_password_456` | Leo Fernandes (Mechanical Engineering) |
| **Student 3** | `/` | `synthetic_student_03` | `demo_password_789` | Nisha Kapoor (Law) |
| **Student 4** | `/` | `synthetic_student_04` | `demo_password_012` | Omar Haddad (Biology) |
| **Student 5** | `/` | `synthetic_student_05` | `demo_password_345` | Ivy Chen (Finance) |

## Key Features (v2)

- **Server-Side Trust Boundary:** Strict Pydantic validation (`extra="forbid"`), salted PBKDF2 password hashing, dummy hashing for unknown usernames, and byte-identical `401` responses to eliminate account-enumeration oracles.
- **Automated Per-Account Containment:** Tracks consecutive failures atomically, quarantines compromised accounts on the 5th failure (`403`), revokes active sessions immediately, and isolates containment so other users remain unaffected.
- **Student Portal (`/`):** Session-backed login with TTL countdown, recent security activity view, failed-attempt alerts since last visit, and a dedicated Locked screen with correlation reference ID and rate-limited unlock requests.
- **SOC Officer Console (`/console/`):** Separate officer authentication with Role-Based Access Control (`lead` vs. `analyst`), live Server-Sent Events (SSE) alert streaming, KPI Overview charts, Account management drawer with audited restore/quarantine reasons, searchable Audit Log with correlation IDs and JSONL export, interactive Attack Lab, and a live `T01`–`T08` Verification matrix.
- **Hardened HTTP Headers:** Enforces Content-Security-Policy (`self`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cache-Control: no-store` on API routes, and per-request correlation IDs.

## Tools & Technologies Used

| Layer | Technologies |
| :--- | :--- |
| **Backend & Security Gateway** | Python 3.12, FastAPI, Uvicorn, Pydantic, PBKDF2, Server-Sent Events (SSE) |
| **Frontend (Portal & Console)** | React, TypeScript, Vite, Tailwind CSS (npm workspaces) |
| **Storage & Alert Pipeline** | In-memory store (cloud demo), Floci GCP Emulator (Firestore + Pub/Sub locally) |
| **Testing & Containers** | Pytest (39 automated backend tests), HTTPX, Docker, Docker Compose, Render |

## Repository Structure

```text
PhishTrace/
├── v2/                         # v2 full-stack upgrade (FastAPI + React Portal & SOC Console)
│   ├── backend/                # FastAPI gateway, RBAC, SSE stream, Firestore/memory stores, 39 pytest tests
│   ├── frontend/               # npm workspace: apps/portal, apps/console, packages/shared
│   ├── Dockerfile              # Multi-stage Node + Python production container
│   ├── docker-compose.yml      # One-command local Docker launch (memory mode)
│   └── README.md               # Detailed v2 architecture, security notes, and known limits
├── main.py                     # v1 hardened FastAPI gateway (frozen at tag v1-submitted)
├── vulnerable_main.py          # v1 intentionally vulnerable baseline for comparison
├── run_tests.py                # v1 T01–T08 automated verification script
├── FINDINGS_AND_TEST_MATRIX.md # v1 security findings and test evidence matrix
└── evidence/                   # v1 test run logs and verification outputs
```

## Setup & Local Execution

### Option 1: Docker (Fastest, Memory Mode)
```bash
cd v2
SEED_LEAD_PASSWORD=LeadOfficer!2027 SEED_ANALYST_PASSWORD=AnalystSock!2027 docker compose up --build
```
Open `http://localhost:8000/` and `http://localhost:8000/console/`.

### Option 2: Local Python + Node (With Automated Tests)
```bash
cd v2/frontend
npm ci && npm run build

cd ../backend
python -m venv .venv
source .venv/Scripts/activate   # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
pytest -v

SEED_LEAD_PASSWORD=LeadOfficer!2027 SEED_ANALYST_PASSWORD=AnalystSock!2027 \
  uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000 --timeout-graceful-shutdown 1
```

### Option 3: Local Floci Emulator (Real Firestore Persistence + Pub/Sub)
```bash
# Terminal 1 (WSL / Floci CLI)
floci gcp start

# Terminal 2 (v2/backend with .venv active)
cp ../.env.example ../.env
# Set STORE_BACKEND=firestore, ALERT_BACKEND=pubsub, EMULATOR_HOST=localhost:4588, and officer passwords in v2/.env
python seed.py
STORE_BACKEND=firestore ALERT_BACKEND=pubsub EMULATOR_HOST=localhost:4588 \
  uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000 --timeout-graceful-shutdown 1

# Optional Terminal 3 (independent Pub/Sub subscriber)
EMULATOR_HOST=localhost:4588 python alert_listener.py
```