# Permanent Sentry 5-Business-Day Periodic Health & Alert-Storm Audit Rule (Strict User Mandate)

The system and any active agent MUST autonomously perform a comprehensive Sentry health, telemetry, and error-elimination audit every 5 working days (Monday through Friday business days) at exactly 09:30 AM IST (Indian Standard Time, UTC+5:30 / 04:00 AM UTC):

## 1. Cadence & Execution Schedule
- **Frequency**: Every 5 working days (business days: Monday through Friday, skipping weekends).
- **Execution Time**: Exactly 09:30 AM IST (04:00 AM UTC / 11:00 PM EST previous day).
- **Autonomous Tracking**: Maintained in system state (`backend/data/sentry_audit_schedule_state.json`) and verified by background sentinels and routine watchdogs.

## 2. Mandatory Audit Scope & Health Checks
1. **Sentry Core & SDK Health**:
   - Query `/api/sentry/status` and `/sentry/status` on the backend.
   - Verify the Sentry SDK is online with `status: healthy` and `sentry_enabled: true`.
2. **Unhandled 500 & Crash Radar**:
   - Audit the latest 48 hours of backend logs (`backend/uvicorn_live.log`) and recent exception traces.
   - Verify zero unhandled 500 errors, zero pending rollback crashes, zero unhandled HTTP exceptions, and zero database collision cascades.
3. **Benign Noise Suppression**:
   - Verify that benign Windows Proactor socket disconnects (`ConnectionResetError`, `[WinError 10054]`), memory-mapped parquet collisions (`[WinError 1224]`), file sharing locks (`[WinError 32]`), transient supervisor reload conflicts (`[WinError 10048]`), and crawler timeouts (`curl: (28)/(56)/(35)/(92)`) remain strictly filtered out and never trigger email alerts.
4. **Alert-Storm Deduplication**:
   - Confirm that `_is_duplicate_storm()` active cache suppresses repeat error bursts within the 5-minute cooldown window across both exception and logentry events, preventing inbox flooding.
5. **PII & Credential Scrubbing**:
   - Audit `_scrub_sensitive_event()` to guarantee that all authorization headers (`Bearer`, `Cookie`, `x-api-key`), session cookies, sensitive query params, breadcrumbs, and user emails/IPs are redacted before any outbound telemetry.
6. **Frontend Sentry & Build Integrity**:
   - Verify that frontend Sentry in `frontend/src/main.jsx` filters out layout observation loops (`ResizeObserver`), transient client network drops, and browser extension noise, and that `npm run build` compiles with 0 errors.

## 3. Strict Verification Mandate (Rule 11)
Before reporting completion to the user:
- Execute at least 3 distinct verification checks with verifiable proof internally.
- Persist audit execution and verification proof to `backend/data/sentry_resolution_3x_proof.json`.
- Present a clean, concise, direct summary without raw ASCII terminal blocks or unformatted log dumps.
