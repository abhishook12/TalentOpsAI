# TalentOps AI — Master System Architecture & Remote Onboarding Pack

> **Purpose**: This document provides the complete, end-to-end context, architectural specifications, configuration rules, and connection instructions for any secondary IDE or remote workstation to understand and work on **TalentOps AI** immediately from Day 1 without requiring personal login credentials.

---

## 1. Project Overview & Mission

**TalentOps AI** is an enterprise-grade autonomous recruitment intelligence and sourcing automation platform. It discovers, enriches, verifies, and stages candidate profiles and recruiter contacts across multiple platforms (LinkedIn, ZoomInfo, Apollo, Indeed, Lusha, Teams, etc.) into a unified high-performance catalog.

### Core Value Pillars
1. **Massive Columnar Catalog**: 440,000+ candidate & recruiter profiles queryable in sub-second latency via DuckDB and local Parquet storage.
2. **Autonomous Background Perpetuity**: 24/7/365 server-side crawlers, profile sweeper loops, and email deliverability engines running without browser dependency.
3. **5-Phase Corporate Email Intelligence Gate**: Real-time SMTP port 25 mailbox handshake probes and pattern deduction (zero synthetic/placeholder emails permitted).
4. **Desktop Scout Fleet**: Cross-platform desktop agent capturing candidate data from browser windows via Windows UIAutomation and visual DOM fusion.

---

## 2. System Architecture & Tech Stack

```
                                  +---------------------------------------+
                                  |         Desktop Scout (PyQt6)         |
                                  |   Windows UIAutomation + DOM Fusion   |
                                  +-------------------+-------------------+
                                                      |
                                                      v  (REST / Heartbeats)
+------------------------+        +-------------------+-------------------+
|  React 18 + Vite Web   | <----> |        FastAPI Backend Server         |
|  Tailwind + TanStack   |        |   Python 3.14 / Uvicorn (Port 8000)   |
|      (Port 5173)       |        +---------+-------------------+---------+
+------------------------+                  |                   |
                                            v                   v
                             +--------------------+   +-------------------+
                             |  DuckDB + Parquet  |   | SQLite / Postgres |
                             | 440k+ Recruiters   |   | Auth, State, Logs |
                             +--------------------+   +-------------------+
```

### Layer Breakdown
| Layer | Tech Stack | Key Directories & Entry Points |
| :--- | :--- | :--- |
| **Backend** | FastAPI, Uvicorn, Python 3.12+, Pydantic v2 | `backend/app/main.py`, `backend/app/routes/`, `backend/app/services/` |
| **Catalog Storage** | DuckDB, Apache Parquet | `backend/data/recruiters_full.parquet`, `backend/app/services/recruiter_store.py` |
| **Relational DB** | SQLite (`talentops.db`), Supabase PostgreSQL | `backend/data/talentops.db`, `backend/app/database.py`, `backend/app/models/` |
| **Frontend** | React 18, Vite, Tailwind CSS, TanStack Query/Router | `frontend/src/App.jsx`, `frontend/src/main.jsx`, `frontend/src/pages/` |
| **Desktop Scout** | Python, PyQt6 / PySide6, Windows UIAutomation | `scout_desktop/app.py`, `scout_desktop/core/`, `scout_desktop/extractor/` |
| **Supervision** | Python OS Supervisor, Windows Task Scheduler | `backend/talentops_supervisor.py` |

---

## 3. Autonomous Background Engines & Intelligence Loops

All background loops run server-side and headless (zero browser UI dependency):

1. **Engine Immunity Sentinel** (`backend/app/services/engine_immunity_sentinel.py`):
   Runs in-process, checks worker heartbeats every 30s, and auto-revives stagnated loops in <5s.
2. **WebHarvest & Search X-Ray** (`backend/app/services/web_harvest_service.py`, `search_xray_service.py`):
   Autonomous target company discovery, career site crawl, and recruiter profile harvesting.
3. **Autonomous Profile Sweeper** (`backend/app/services/autonomous_profile_sweeper.py`):
   Continuous data hygiene, deduping, and enrichment of staged records.
4. **5-Phase Corporate Email Intelligence Gate** (`backend/app/services/email_intelligence_service.py`):
   - *Phase 1*: Domain & entity normalization (stripping platform noise like "LinkedIn").
   - *Phase 2*: Colleague email pattern mining from the 440k+ catalog.
   - *Phase 3*: Permutation synthesis (`first.last`, `f_last`, etc.).
   - *Phase 4*: Port 25 SMTP & MX deliverability handshake (`SMTP_VERIFIED` / `CATCHALL_VERIFIED`).
   - *Phase 5*: Master DB committal. Hard-blocks synthetic dummy emails (`@unknown.com`).
5. **Supervisor Process** (`backend/talentops_supervisor.py`):
   Permanent OS-level watchdog ensuring FastAPI and background engines remain up across reboots.

---

## 4. Non-Negotiable System Rules (Codified in `AGENTS.md`)

Any AI assistant or developer working on TalentOps AI **must strictly obey** these permanent rules:

1. **Check 3 Times Rule (Rule 11)**:
   Whenever completing a task, verify the changes internally across at least **3 distinct checks with proof** before reporting completion. Never report unverified code.
2. **Scout Dual-Sync Mandate**:
   Any change made to Desktop Scout (`scout_desktop/`) MUST simultaneously be synchronized across Backend routes, Telemetry, and the Frontend UI (Drawer, Sidebar version pill, Hub).
3. **Output Presentation Mandate**:
   Never dump raw ASCII terminal blocks or verbose `[PROOF ...]` code logs in responses. Present clean, structured markdown summaries.
4. **Perpetual Engine Immortality**:
   Never introduce code that pauses, terminates, or gates background engines behind user browser actions. Engines run 24/7/365.
5. **Sentry 5-Business-Day Periodic Health Audit (Rule 7)**:
   Every 5 working days at 09:30 AM IST (04:00 AM UTC), run a comprehensive Sentry telemetry and error-elimination audit (`backend/data/sentry_audit_schedule_state.json`).

---

## 5. How to Connect the Second Computer (Without Sharing Logins)

To allow the second computer or remote IDE to work on this repository without needing personal credentials:

### Method A: VS Code / Cursor Remote Tunnel (Recommended — Zero File Transfer)
This lets the remote IDE edit, run, and debug directly on this host machine securely over an encrypted Microsoft tunnel:
1. On this host machine, open PowerShell and run:
   ```powershell
   code tunnel
   # or for Cursor: cursor tunnel
   ```
2. Authenticate once via GitHub. It will output a tunnel URL (e.g., `https://vscode.dev/tunnel/<machine-name>`).
3. On the second computer's IDE:
   - Install the **Remote - Tunnels** extension.
   - Connect to the tunnel `<machine-name>`.
   - The remote IDE now has full filesystem and terminal access to `C:\TalentOpsAI` without any local files or sensitive tokens leaving the host.

### Method B: Git Repository with Scoped Deploy Key
If the second computer needs its own independent copy of the code:
1. Generate an SSH deploy key or fine-grained GitHub token scoped strictly to **Read/Write** on this single repository (no access to your personal GitHub account).
2. On the second computer, clone:
   ```bash
   git clone git@github.com:<your-org>/TalentOpsAI.git
   cd TalentOpsAI
   ```
3. Copy the sanitized `.env.example` configurations (see Section 6 below).

### Method C: Local Network Share (SMB / SSH)
If both computers are on the same Wi-Fi / LAN:
1. Share `C:\TalentOpsAI` on the local network as a read/write network share.
2. Mount the share on the second computer (e.g., `\\host-pc\TalentOpsAI` or via SSHFS).
3. Open the folder in the second computer's IDE.

---

## 6. Configuration Checklist & Environment Setup

Provide the second IDE with the following environment configuration files:

### Backend `.env` (`backend/.env`)
```ini
# Environment
ENVIRONMENT=development
PORT=8000
HOST=127.0.0.1

# Database Configuration
DATABASE_URL=sqlite:///./data/talentops.db
PARQUET_FILE_PATH=./data/recruiters_full.parquet

# Sentry Monitoring (Development DSN or mock)
SENTRY_DSN=
SENTRY_ENABLED=true

# Auth Secrets (Generate a local random secret for dev)
SECRET_KEY=talentops_dev_secret_key_change_in_prod_1234567890
ACCESS_TOKEN_EXPIRE_MINUTES=1440

# Scraper & Rate Limit Gates
DYNAMIC_SCRAPER_HEADLESS=true
RAM_GUARD_THRESHOLD_PERCENT=90.0
```

### Frontend `.env` (`frontend/.env`)
```ini
VITE_API_BASE_URL=http://127.0.0.1:8000
VITE_SCOUT_VERSION=2.14.7
VITE_ENABLE_SENTRY=true
VITE_SENTRY_DSN=
VITE_GOOGLE_CLIENT_ID=dummy-client-id-for-dev.apps.googleusercontent.com
```

---

## 7. Day-One Quickstart Commands for the Second IDE

Once connected, run these commands to verify the environment:

### Step 1: Backend Setup
```bash
cd backend
python -m venv venv
# Windows:
.\venv\Scripts\activate
# Linux/macOS:
# source venv/bin/activate

pip install -r requirements.txt
python -m pytest tests/test_sentry_audit_rule.py --basetemp=.pytest_temp_local
```

### Step 2: Frontend Setup
```bash
cd ../frontend
npm install
npm run build   # Must compile with 0 errors
```

### Step 3: Run the Services
- **Backend**: `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload`
- **Frontend**: `npm run dev` (Available on `http://localhost:5173`)
- **Health Check**: `curl http://127.0.0.1:8000/ping` -> `{"status":"ok"}`
- **Sentry Check**: `curl http://127.0.0.1:8000/api/sentry/status` -> `{"status":"healthy"}`
