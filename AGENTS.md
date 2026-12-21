# Permanent Scout Dual-Sync Rule (Strict Mandate)



Whenever ANY update, platform addition, heuristic enhancement, field extraction modification, or configuration change (even small changes) is made to Desktop Scout (scout_desktop/), it MUST simultaneously and automatically be updated and synchronized across the Web Site Scout, Backend, and Fleet Dashboard without requiring the user to remind you.



## 1. Scope & Synchronization Requirements



Every change touching Desktop Scout must be audited and applied across the following layers:



### A. Desktop Scout (scout_desktop/)

1. Target Allowlist & Window Filtering:

   - scout_desktop/core/window_tracker.py: Ensure window process and title matching include the platform (e.g., Target 7: ZoomInfo, Apollo).

   - scout_desktop/app.py: Ensure Gate 3 allowed_domains contains the target domain(s).

2. Browser & Context Classification:

   - scout_desktop/core/browser_tracker.py: Register platform in KNOWN_PLATFORMS, define context regex (e.g. /profile/, /contacts, /search), and add title parsing patterns.

3. Extraction & Noise Filtering:

   - scout_desktop/extractor/patterns.py: Add platform-specific UI action words to UI_ACTIONS and non-candidate noise blacklist.

   - scout_desktop/extractor/semantic_factorizer.py: Register platform in is_verified_sourcing_platform and factorize candidate names, titles, and breadcrumbs.

   - scout_desktop/extractor/entity_extractor.py: Add layout parsing, breadcrumbs, and regex matching.

4. Desktop UI & Versioning:

   - scout_desktop/ui/main_window.py: Include platform scanning states, active status badges, and allowlist labels.

   - scout_desktop/config.json & scout_desktop/version.py: Maintain synchronized version numbering.



### B. Backend Services & Telemetry (backend/)

1. Contributor & Telemetry Ingestion:

   - backend/app/services/scout_contributor_service.py: Add platform to default source_counts breakdown and URL attribution heuristics.

   - backend/app/routes/scout_contributors.py: Update endpoint docs and API response filters.

2. Staging & Processing Pipelines:

   - backend/app/models/staging_models.py & backend/app/services/discovery_processor.py: Support new extraction attributes and platform sources.



### C. Web Frontend & Fleet UI (frontend/)

1. Scout Drawer & Profile Badges:

   - frontend/src/components/ScoutUserProfileDrawer.jsx: Add custom color, background badge, icon, and platform category descriptor in the Source breakdown tab.

2. Navigation & Versioning:

   - frontend/src/components/Sidebar.jsx: Update Desktop Scout version pill to match desktop release.

3. Hub & Onboarding Documentation:

   - frontend/src/pages/ExtensionHub.jsx: Reflect all newly supported sourcing platforms.



---



## 2. Strict Verification Mandate (Rule 11) & Output Cleanliness Rule

- Execute at least 3 distinct verification checks with verifiable proof internally before reporting completion.

- Verify Desktop extraction logic, Backend telemetry/source counting, and Frontend build integrity.

- **Output Presentation Mandate (Strict User Directive)**: Do NOT print or dump raw ASCII terminal blocks, raw verification logs, or verbose [PROOF ...] code blocks in final responses. Perform all required checks internally and present clear, concise, direct summaries.



---



## 3. Permanent Autonomous Engine Perpetuity & Never-Stop Mandate (Strict User Mandate)



All autonomous discovery, harvesting, enrichment, and pipeline background engines MUST run perpetually 24/7/365 without exception:



1. **Zero Browser Dependency**: All background engines (WebHarvest, Night Sweeper, Offline Buffer Watchdog, Sequence Schedulers) MUST operate 100% server-side and headless. Under NO circumstances should any crawler or background process depend on whether a browser tab (`localhost:5173`) is open, focused, minimized, or closed.

2. **Anti-Starvation & Immortality Guard**: Seed generators and target selection loops must NEVER enter a 0-target idle deadlock when domains enter cooldown. Expired cooldowns must automatically decay, and emergency immortal baseline seeds must activate to guarantee perpetual cycle execution.

3. **Internal Auto-Revival (Engine Immunity Sentinel)**: The in-process `EngineImmunitySentinel` must remain active in `main.py`, checking engine heartbeats every 30s and auto-reviving any stopped or stagnated loop in <5 seconds.

4. **OS-Level Process Supervisor**: `backend/talentops_supervisor.py` must remain permanently running via Windows Startup (`shell:startup`) and Windows Task Scheduler (`TalentOpsPerpetualSupervisor`). If the backend process ever crashes, terminates, or the PC wakes from sleep/hibernation, the supervisor must immediately auto-relaunch it.

5. **No Code May Break This Guarantee**: No future agent is permitted to disable, remove, or comment out these sentinel layers or make background workers contingent on user UI actions.



---



## 4. Permanent System Architecture Mandate — Systemic Embedding of User Directives (Strict User Mandate)



Every user requirement, rule, instruction, or architectural preference is a PERMANENT, NON-NEGOTIABLE COMMAND to be implemented directly into the system code, automated pipelines, database schemas, and background sentinels:



1. **Never a One-Off Patch**: Every instruction given by the user must be engineered as a permanent, systemic mechanism. It must automatically govern all current records AND all upcoming, future discoveries without requiring the user to ever repeat the instruction.

2. **Permanent Autonomous Ingestion Compliance**: All background harvesters, crawlers, Desktop Scout nodes, and staging enrichers must permanently adhere to user commands natively during every execution loop.

3. **No Code May Dilute User Directives**: Future agents are forbidden from reverting, softening, bypassing, or removing logic codified per user directives.



---



## 5. Permanent Autonomous Corporate Email Intelligence & Deliverability Gate (Strict Mandate)



Whenever ANY candidate profile is staged or ingested that has a confirmed or inferrable company but lacks a confirmed, deliverable email, the system MUST autonomously execute the following 5-phase intelligence loop:



1. **Phase 1: Autonomous Domain & Entity Resolution**:

   - Company names must never be platform noise (`Linkedin`, `Google`, `Facebook`, etc.).

   - If raw company is a platform name or missing, infer the true company from the URL context (e.g. `/company/<slug>/`) or source page title.

   - Clean UI action terms (`Contact`, `View Profile`, `Connect`, etc.) out of job titles immediately.

   - Resolve company's canonical corporate domain via dictionary, database match (whitespace-insensitive slug matching), and DNS MX verification.

2. **Phase 2: Cross-Colleague Pattern Mining**:

   - Query existing colleagues in the master catalog (`recruiters`) at that corporate domain.

   - Reverse-engineer empirical email formulas (`first.last`, `f_last`, `first`, `first_last`, etc.) from verified colleagues.

   - Prioritize empirical colleague patterns over generic seeds.

3. **Phase 3: Multi-Formula Permutation Synthesis**:

   - Synthesize corporate email candidates for the person using the deduced company formula(s).

4. **Phase 4: Non-Intrusive Live Deliverability Probing (Port 25 SMTP & MX)**:

   - Perform live DNS MX lookup and identify provider (Google Workspace, Microsoft 365, etc.).

   - Execute non-intrusive Port 25 SMTP RCPT TO mailbox handshake probes.

   - Code 250: Mailbox exists -> verified deliverable (`SMTP_VERIFIED`).

   - Code 550: Server rejects mailbox -> cycle through remaining permutations until finding deliverable format or concluding bounce.

   - Catchall: Assign `CATCHALL_VERIFIED` / `PATTERN_VERIFIED` with high confidence.

   - Auto-persist verified formulas to `company_email_patterns` to train the intelligence registry for future colleagues.

5. **Phase 5: Master DB Committal & Hard Lockdown**:

   - Attach ONLY deliverable corporate emails.

   - Synthetic placeholder emails (`@unknown.com`, `@noemail.talentops`) are HARD BLOCKED across all gates and databases.

---

## 6. Permanent Agent Model-Routing Policy (Cost and Quality Mandate)

For all future TalentOpsAI work, route model effort according to task risk and
complexity so routine work remains efficient without weakening engineering quality:

1. **Strongest available coding/reasoning model required** for architecture,
   security, authentication, database changes, migrations, production deployment,
   incident diagnosis, complex multi-file changes, final code review, and release
   approval.
2. **Efficient model may be used** only for tightly scoped, reversible work such
   as file discovery, log collection, status checks, simple formatting, mechanical
   edits with a clear specification, and test-output summarization.
3. **Strong-model review is mandatory** before any efficient-model work is
   committed, deployed, merged, or used to make a consequential product decision.
4. When task scope becomes ambiguous, security-sensitive, data-affecting, or
   production-impacting, escalate it immediately to the strongest available model.
5. Prefer the smallest model effort that can safely complete a bounded task, but
   never trade away verification, security, correctness, or user-data protection
   merely to conserve usage.

---

## 7. Permanent Sentry 5-Business-Day Periodic Health & Alert-Storm Audit Rule (Strict User Mandate)

The system and any active agent MUST autonomously perform a comprehensive Sentry health, telemetry, and error-elimination audit every 5 working days (Monday through Friday business days) at exactly 09:30 AM IST (Indian Standard Time, UTC+5:30 / 04:00 AM UTC):

1. **Cadence & Execution Schedule**:
   - **Frequency**: Every 5 working days (business days: Monday through Friday, skipping weekends).
   - **Execution Time**: Exactly 09:30 AM IST (04:00 AM UTC).
   - **Autonomous Tracking**: Maintained in system state (`backend/data/sentry_audit_schedule_state.json`) and verified by background sentinels and routine watchdogs.

2. **Mandatory Audit Scope & Health Checks**:
   - **Sentry Core & SDK Health**: Query `/api/sentry/status` and `/sentry/status` on the backend to verify the Sentry SDK is online with `status: healthy` and `sentry_enabled: true`.
   - **Unhandled 500 & Crash Radar**: Audit the latest 48 hours of backend logs (`backend/uvicorn_live.log`) and recent exception traces for unhandled 500 errors, pending rollback crashes, unhandled HTTP exceptions, or database collision cascades.
   - **Benign Noise Suppression**: Verify that benign Windows Proactor socket disconnects (`ConnectionResetError`, `[WinError 10054]`), memory-mapped parquet collisions (`[WinError 1224]`), file sharing locks (`[WinError 32]`), transient supervisor reload conflicts (`[WinError 10048]`), and crawler timeouts (`curl: (28)/(56)/(35)/(92)`) remain strictly filtered out and never trigger email alerts.
   - **Alert-Storm Deduplication**: Confirm that `_is_duplicate_storm()` active cache suppresses repeat error bursts within the 5-minute cooldown window across both exception and logentry events, preventing inbox flooding.
   - **PII & Credential Scrubbing**: Audit `_scrub_sensitive_event()` to guarantee that all authorization headers (`Bearer`, `Cookie`, `x-api-key`), session cookies, sensitive query params, breadcrumbs, and user emails/IPs are redacted before any outbound telemetry.
   - **Frontend Sentry & Build Integrity**: Verify that frontend Sentry in `frontend/src/main.jsx` filters out layout observation loops (`ResizeObserver`), transient client network drops, and browser extension noise, and that `npm run build` compiles with 0 errors.

3. **Rule 11 Triple-Verification Mandate**:
   - Any remediation, rule check, or audit execution MUST be verified across at least 3 distinct internal checks with proof before reporting completion to the user.

---

## 8. Permanent 70% Supabase Database Size & Cached Egress Hard-Stop Mandate (Strict User Mandate)

For ALL Supabase projects (both live app and `TalentOps Archive`) and ALL work (functions, data, storage, migrations, queries, or background jobs), **Database Size** and **Cached Egress / Egress** MUST NEVER exceed **70%** of their Free Plan limits:

1. **Non-Negotiable 70% Hard Thresholds**:
   - **Database Size (`0.5 GB` limit)**: Hard stop at **70%** (`350 MiB` / `367,001,600` bytes).
   - **Cached Egress & Egress (`5 GB` limit)**: Hard stop at **70%** (`3.5 GiB` / `3,758,096,384` bytes).
   - **Storage Size (`1 GB` limit)**: Hard stop at **70%** (`700 MiB` / `734,003,200` bytes).

2. **Immediate Stop-Work & Freeze Protocol**:
   - Regardless of any RLS, SQL, feature, or pipeline task, if Database Size OR Cached Egress/Egress reaches or approaches **70%** of its limit, all building, bulk writes, imports, enrichments, and high-egress operations MUST **STOP IMMEDIATELY** and keep everything as-is (`ResourceLockdownController.trigger_lockdown(...)`).
   - No agent may bypass, raise, or soften these 70% thresholds.

---

## 9. Permanent Storage-First & Minimal-Database Mandate (Strict User Mandate)

To keep the **0.5 GB Database Size** at the absolute minimum:
1. **Storage Over Database**: All bulk data — recruiter profiles, company records, enrichment payloads, and source archives — MUST be stored as compact **`.jsonl.gz` or Parquet shards** in private Supabase Storage (`talentops-archive`, `1 GB` limit / `700 MiB` @ 70%) rather than Postgres tables.
2. **Minimal Hot DB**: The `0.5 GB` Postgres database is reserved strictly for lightweight operational tables (auth/accounts, active campaigns, delivery logs, and compact manifest/shard pointers). Avoid storing bulk raw files, large HTML blobs, or duplicate history in Postgres.
3. **Egress-Safe Local Delta Cache**: Reads/searches MUST query the local shard cache (DuckDB/local files) and only fetch changed/new shards by SHA-256 hash, protecting the **3.5 GiB (70%) Egress / Cached Egress** cap.

---

## 10. Permanent Once-Per-Day 3:30 PM IST Push & Merge Gate (Strict User Mandate)

1. **Once-Per-Day Limit**: Across all work in a day, agents may push code changes, open/update PRs, or merge **AT MOST ONCE PER DAY**, at **3:30 PM IST (10:00 AM UTC)** on the **5 working days (Monday–Friday)**.
2. **Mandatory User Confirmation**: At **3:30 PM IST** on each working day, the agent MUST ask the user whether to push/merge the day's saved changes. Do NOT push or merge until the user explicitly confirms.
3. **Hold Locally Until 3:30 PM IST**: Outside that approved daily window, keep all completed, tested changes committed locally on the working branch.

---

## 11. Permanent 25+ Day Cloud Credit-Saver & Mandatory-Only Cloud Services Rule (Strict User Mandate)

To guarantee that cloud credits/quotas (Neon `100 CU-hours/month` <= `4.0 CU-hours/day`, Render `750 hours/month`, Supabase Storage `70%` cap, Vercel `100 GB/month`) survive **at least 25 days per month**:

1. **Mandatory-Only Cloud Runtime (`cloud_credit_saver` in `backend/app/main.py`)**:
   - On Render cloud web instances (`RENDER` / `RENDER_SERVICE_ID`), ONLY the **Site** (HTTP API/UI), **Campaigns** (`restart_active_campaigns`, `recover_queued_launches`, `timeout_stuck_emails_sweep`, `sequence_scheduler`, `outlook_feedback_watcher` at `300s` interval), **Search & Recruiters** (`recruiter_store` + `archive_shard_sync` + DuckDB), and `memory_sentinel` may run.
   - All non-essential background crawlers, enrichers, and keep-alive loops (`web_harvest_engine`, `autonomous_sweeper`, `discovery_batch_processor_loop`, `sync_engine_loop`, `sentinel_engine`, `quality_engine`, `verification_engine`, `data_filler_engine`, `campaign_priority_service`, `engine_immunity_sentinel`, `database_synchronizer`, `resource_guardian`, `backup_service.run_daily_backup_loop`, `_auto_name_past_campaigns`) MUST remain **halted** on Render cloud web.
2. **Ask User Before Changing**:
   - **No AI or agent is permitted to remove, weaken, bypass, or re-enable halted cloud background workers** without first asking the user and receiving explicit confirmation.

---

## 12. Permanent Simple Language Rule (Strict User Mandate)

- **Always talk to the user in very simple, plain, everyday English.**
- Use short sentences and simple words.
- Avoid technical jargon, long file/code names, and complicated explanations unless the user asks for them.

---

## 13. Permanent Universal Limit-Protection & Pause-Before-Harm Mandate (Strict User Mandate)

Anyone (human, IDE, or AI agent) cloning or working on this repository **MUST** obey this rule automatically:

1. **Pause Before Harming Any Free-Tier Limit**: Before running any update, import, migration, upload, download, cron job, polling loop, or new service integration, check whether it can push **Supabase** (`350 MB` DB / `700 MB` Storage / `3.5 GB` Egress = **70%**), **Render** (`512 MB` RAM / `750 hrs/mo`), **Vercel** (`100 GB/mo`), **Resend** (`100/day` system emails only), or **Upstash** over free-tier limits.
2. **Immediate Pause / Ignore**: If an operation can harm or approach those limits, **PAUSE or SKIP it immediately** and tell the user in simple words before proceeding.
3. **Zero Large Binary Egress**: Never store or serve large installer files (`.exe`, `.zip`, `.msi`) from Supabase Storage or Vercel.
4. **Never Weaken Runtime Guards**: Do not raise `MAX_DB_SIZE_MB` (`350.0`), `MAX_STORAGE_SIZE_MB` (`700.0`), or `MAX_EGRESS_GB` (`3.5`) in `backend/app/resource_lockdown.py`, do not remove `cloud_credit_saver` in `backend/app/main.py`, and do not route mass mailing through Resend.
5. **Universal Check Command**: Run `npm run check:limits` (or `python scripts/check_limits_policy.py`) before committing or pushing. All checks must pass with zero network/database cost.




