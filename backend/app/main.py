import os
os.environ.setdefault('MALLOC_ARENA_MAX', '2')
import logging
import os
import sys
import time

_BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)
_REPO_ROOT = os.path.dirname(_BACKEND_DIR)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from fastapi import FastAPI, Depends, Request, Response
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from sqlalchemy import text
from sqlalchemy.orm import Session
from .config import (
    CORS_ORIGINS,
    IS_PRODUCTION,
    ENV as APP_ENV,
    ENABLE_DATA_FILLER_ENGINE,
    ENABLE_EMAIL_VERIFICATION_ENGINE,
    ENABLE_QUALITY_ENGINE,
    ENABLE_SENTINEL_ENGINE,
    ENABLE_DISCOVERY_LOOP,
    ENABLE_SYNC_ENGINE,
    ENABLE_TIMEOUT_SWEEP,
    ENABLE_SYNC_MANAGER,
)
from .routes import recruiters, companies, vendors, candidates, submissions, analytics, admin, auth, actions, updates, ai, campaigns, harvester, users, visitor_analytics, notifications, bridge, accounts, extension, staging, system_windows
from .database import get_db, engine, Base
from .models import models, auth_models, staging_models, data_quality_models, extension_models, update_models, ai_models, knowledge_models
from .create_indexes import create_performance_indexes


from .core.logger import setup_logger
logger = setup_logger(level=logging.INFO if IS_PRODUCTION else logging.DEBUG)

def _ensure_core_schema(db_engine):
    """Ensure core database tables and critical columns exist. Run once by the leader worker."""
    try:
        from .models.campaigns import ensure_campaign_tables
        ensure_campaign_tables()
        Base.metadata.create_all(bind=db_engine)
        try:
            from .services.schema_sync import ensure_canonical_schema, ensure_canonical_indexes
            ensure_canonical_schema(db_engine)
            ensure_canonical_indexes(db_engine, include_unique_constraints=False)
        except Exception as sync_err:
            logger.warning("Canonical schema sync warning: %s", sync_err)
        logger.info("Core database tables initialized successfully via Base.metadata.create_all.")

        from sqlalchemy import inspect
        insp = inspect(db_engine)
        if insp.has_table("scout_releases"):
            existing_cols = {col["name"] for col in insp.get_columns("scout_releases")}
            scout_rel_cols = {
                "installer_url": "VARCHAR(500)",
                "published_at": "TIMESTAMP",
                "release_date": "TIMESTAMP",
                "approved_at": "TIMESTAMP",
                "released_at": "TIMESTAMP",
                "is_current": "BOOLEAN DEFAULT TRUE",
                "is_public": "BOOLEAN DEFAULT TRUE",
                "artifact": "VARCHAR(100) DEFAULT 'TalentOpsScoutSetup.exe'",
                "artifact_url": "VARCHAR(500)",
            }
            with db_engine.begin() as conn:
                for col, col_type in scout_rel_cols.items():
                    if col not in existing_cols:
                        conn.execute(text(f"ALTER TABLE scout_releases ADD COLUMN IF NOT EXISTS {col} {col_type}"))
        logger.info("Scout release column schema verified.")

        if insp.has_table("scout_installations"):
            existing_cols = {col["name"] for col in insp.get_columns("scout_installations")}
            scout_inst_cols = {
                "last_broadcast_seen_id": "VARCHAR(64)",
                "pending_update_version": "VARCHAR(32)",
            }
            with db_engine.begin() as conn:
                for col, col_type in scout_inst_cols.items():
                    if col not in existing_cols:
                        conn.execute(text(f"ALTER TABLE scout_installations ADD COLUMN IF NOT EXISTS {col} {col_type}"))
        if insp.has_table("users"):
            with db_engine.begin() as conn:
                conn.execute(text("ALTER TABLE users ALTER COLUMN avatar_url TYPE TEXT;"))
        logger.info("Users table avatar_url schema verified as TEXT.")

        if insp.has_table("discovery_staging"):
            existing_cols = {col["name"] for col in insp.get_columns("discovery_staging")}
            staging_cols = {
                "entity_type": "VARCHAR(30)",
                "page_type": "VARCHAR(50)",
                "canonical_profile_url": "VARCHAR(500)",
                "field_confidence_json": "TEXT",
                "evidence_json": "TEXT",
                "geo_region": "VARCHAR(30)",
                "geo_confidence": "FLOAT",
            }
            with db_engine.begin() as conn:
                for col, col_type in staging_cols.items():
                    if col not in existing_cols:
                        conn.execute(text(f"ALTER TABLE discovery_staging ADD COLUMN IF NOT EXISTS {col} {col_type}"))
            logger.info("discovery_staging column schema verified.")
    except Exception as e:
        logger.warning("Core database table initialization warning: %s", e)

# Unconditionally guarantee core schema consistency across SQLite & PostgreSQL
try:
    if "sqlite" in str(engine.url):
        _ensure_core_schema(engine)
except Exception as _schema_err:
    logger.warning("Initial core schema verification warning: %s", _schema_err)


RUN_STARTUP_MIGRATIONS = os.getenv("RUN_STARTUP_MIGRATIONS", "false").lower() in ("1", "true", "yes")

if RUN_STARTUP_MIGRATIONS:
    try:
        try:
            from .database_security import enforce_database_rls_and_security
            enforce_database_rls_and_security(engine)
        except Exception as e:
            logger.warning("Error enforcing RLS security on startup: %s", e)
        if os.getenv("CREATE_INDEXES_AT_STARTUP", "false").lower() in ("1", "true", "yes"):
            try:
                create_performance_indexes()
            except Exception as e:
                logger.warning("Error creating indexes at startup: %s", e)
    except Exception as e:
        logger.warning("Startup migrations skipped due to database error: %s", e)
else:
    logger.info("Skipping startup migrations/index creation (RUN_STARTUP_MIGRATIONS=false)")

if RUN_STARTUP_MIGRATIONS:
    try:
        from sqlalchemy.orm import Session as OrmSession
        with OrmSession(engine) as _db:
            try:
                _db.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
                _db.commit()
            except Exception:
                _db.rollback()

            # Ensure critical tables (like extension_discovery_events, discovery_staging, resolved_persons, scout_releases) are created
            try:
                from .models import extension_models, staging_models, update_models
                Base.metadata.create_all(bind=_db.get_bind())
            except Exception as e:
                logger.warning("Error ensuring model tables: %s", e)
            
            try:
                from .seed_roles import seed_roles_and_permissions
                seed_roles_and_permissions(_db)
            except Exception as e:
                logger.error("Error seeding roles: %s", e)

            try:
                from .services.backup_service import BackupService
                BackupService()
            except Exception as e:
                logger.warning("Backup service skipped: %s", e)

            admin.migrate_page_visits(_db)
            try:
                from sqlalchemy import inspect
                def _ensure_columns(table_name: str, columns: dict[str, str]) -> None:
                    try:
                        insp = inspect(_db.get_bind())
                        if not insp.has_table(table_name):
                            return
                        existing = {col["name"] for col in insp.get_columns(table_name)}
                        for column, definition in columns.items():
                            if column not in existing:
                                _db.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {column} {definition}"))
                        _db.commit()
                    except Exception as err:
                        _db.rollback()
                        logger.warning("Error ensuring columns for %s: %s", table_name, err)

                _ensure_columns("recruiters", {
                    "source_job_id": "VARCHAR(36)",
                    "raw_data": "TEXT",
                    "metadata_json": "TEXT",
                    "tags": "TEXT",
                    "title": "VARCHAR(150)",
                    "email2": "VARCHAR(150)",
                    "phone2": "VARCHAR(30)",
                    "email3": "VARCHAR(150)",
                    "phone3": "VARCHAR(30)",
                    "email4": "VARCHAR(150)",
                    "phone4": "VARCHAR(30)",
                    "alternate_emails": "TEXT",
                    "alternate_phones": "TEXT",
                    "review_reason": "TEXT",
                    "linkedin": "VARCHAR(255)",
                    "notes": "TEXT",
                    "location_confidence": "VARCHAR(20) DEFAULT 'high'",
                    "completeness_score": "INTEGER DEFAULT 0",
                    "needs_review": "BOOLEAN DEFAULT FALSE",
                    "is_active": "BOOLEAN DEFAULT TRUE",
                    "data_source": "VARCHAR(100) DEFAULT 'manual'",
                    "trust_score": "INTEGER DEFAULT 100",
                    "state_source": "VARCHAR(100)",
                    "state_confidence": "VARCHAR(20)",
                    "state_reason": "TEXT",
                    "last_scan_at": "TIMESTAMP",
                })

                _ensure_columns("companies", {
                    "source_job_id": "VARCHAR(36)",
                    "raw_data": "TEXT",
                    "metadata_json": "TEXT",
                    "tags": "TEXT",
                    "normalized_company_name": "VARCHAR(255)",
                    "state": "VARCHAR(2)",
                    "trust_score": "INTEGER DEFAULT 100",
                    "data_source": "VARCHAR(100) DEFAULT 'manual'",
                })

                _ensure_columns("upload_jobs", {
                    "current_step": "VARCHAR(100)",
                    "progress_percent": "INTEGER DEFAULT 0",
                    "file_size_bytes": "INTEGER DEFAULT 0",
                    "valid_rows": "INTEGER DEFAULT 0",
                    "warning_rows": "INTEGER DEFAULT 0",
                    "duplicate_rows": "INTEGER DEFAULT 0",
                    "possible_duplicate_rows": "INTEGER DEFAULT 0",
                    "enriched_rows": "INTEGER DEFAULT 0",
                    "failed_rows": "INTEGER DEFAULT 0",
                    "error_message": "TEXT",
                    "last_heartbeat_at": "TIMESTAMP",
                    "updated_at": "TIMESTAMP DEFAULT NOW()",
                })
                _ensure_columns("smart_import_jobs", {
                    "filename": "VARCHAR(255)",
                    "status": "VARCHAR(50) DEFAULT 'mapping'",
                    "current_step": "VARCHAR(100)",
                    "progress_percent": "INTEGER DEFAULT 0",
                    "file_size_bytes": "INTEGER DEFAULT 0",
                    "total_rows": "INTEGER DEFAULT 0",
                    "processed_rows": "INTEGER DEFAULT 0",
                    "valid_rows": "INTEGER DEFAULT 0",
                    "warning_rows": "INTEGER DEFAULT 0",
                    "error_rows": "INTEGER DEFAULT 0",
                    "duplicate_rows": "INTEGER DEFAULT 0",
                    "possible_duplicate_rows": "INTEGER DEFAULT 0",
                    "enriched_rows": "INTEGER DEFAULT 0",
                    "inserted_rows": "INTEGER DEFAULT 0",
                    "skipped_rows": "INTEGER DEFAULT 0",
                    "failed_rows": "INTEGER DEFAULT 0",
                    "started_at": "TIMESTAMP DEFAULT NOW()",
                    "completed_at": "TIMESTAMP",
                    "error_message": "TEXT",
                    "last_heartbeat_at": "TIMESTAMP",
                    "updated_at": "TIMESTAMP DEFAULT NOW()",
                    "user_email": "VARCHAR(150)",
                    "column_mapping": "TEXT",
                    "detected_format": "VARCHAR(100)",
                    "format_confidence": "INTEGER DEFAULT 100",
                })
                _ensure_columns("email_logs", {
                    "body_html": "TEXT",
                    "is_deleted": "BOOLEAN DEFAULT FALSE",
                })
                
                _ensure_columns("connected_email_accounts", {
                    "smtp_host": "VARCHAR(255)",
                    "smtp_port": "INTEGER",
                    "smtp_user": "VARCHAR(255)",
                    "smtp_pass": "TEXT",
                    "health_status": "VARCHAR(50) DEFAULT 'unknown'",
                    "last_verified_at": "TIMESTAMP",
                })
                
                _ensure_columns("user_bridge_status", {
                    "uptime_seconds": "INTEGER DEFAULT 0",
                })

                _ensure_columns("smart_import_rows", {
                    "job_id": "VARCHAR(36)",
                    "original_row_index": "INTEGER",
                    "recruiter_name": "VARCHAR(255)",
                    "email": "VARCHAR(255)",
                    "phone": "VARCHAR(50)",
                    "company_name": "VARCHAR(255)",
                    "state": "VARCHAR(100)",
                    "location": "VARCHAR(255)",
                    "linkedin": "VARCHAR(255)",
                    "title": "VARCHAR(255)",
                    "specialization": "VARCHAR(255)",
                    "notes": "TEXT",
                    "raw_json": "TEXT",
                    "status": "VARCHAR(50) DEFAULT 'Ready'",
                    "validation_issues": "TEXT",
                })

                _ensure_columns("source_connectors", {
                    "source_reliability": "FLOAT DEFAULT 0.85",
                    "field_reliability_json": "TEXT DEFAULT '{}'",
                    "cost_per_query_usd": "FLOAT DEFAULT 0.0",
                    "supported_data_categories": "TEXT DEFAULT '[]'",
                    "rate_limit_rpm": "INTEGER DEFAULT 60",
                    "retention_rules_json": "TEXT DEFAULT '{}'",
                })

                _ensure_columns("scout_releases", {
                    "installer_url": "VARCHAR(500)",
                    "published_at": "TIMESTAMP",
                    "release_date": "TIMESTAMP",
                    "approved_at": "TIMESTAMP",
                    "released_at": "TIMESTAMP",
                    "is_current": "BOOLEAN DEFAULT TRUE",
                    "is_public": "BOOLEAN DEFAULT TRUE",
                    "artifact": "VARCHAR(100) DEFAULT 'TalentOpsScoutSetup.exe'",
                    "artifact_url": "VARCHAR(500)",
                })
            except Exception as e:
                logger.warning("Import batch column migration warning: %s", e)
    except Exception as e:
        logger.warning("Migration warning: %s", e)

from .core.sentry import init_sentry, is_sentry_active, capture_exception, capture_security_alert
init_sentry()

app = FastAPI(
    title="TalentOps AI",
    description="Recruitment Operations Intelligence Platform",
    version="1.1.0",
    docs_url=None if IS_PRODUCTION else "/docs",
    redoc_url=None if IS_PRODUCTION else "/redoc",
    openapi_url=None if IS_PRODUCTION else "/openapi.json",
)

from .core.security_sentinel import AutonomousSecurityMiddleware, security_sentinel
app.add_middleware(AutonomousSecurityMiddleware)

from .core.limiter import limiter
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

import uuid
from .core.logger import request_id_var

from .core.gateway_middleware import TalentOpsGatewayMiddleware
app.add_middleware(TalentOpsGatewayMiddleware)
app.add_middleware(GZipMiddleware, minimum_size=1000)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|.*\.talentops\.ai|talent-ops-ai[\w-]*\.vercel\.app)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Total-Count", "ETag", "Cache-Control"],
)

from fastapi.responses import JSONResponse
from fastapi import Request
from sqlalchemy.exc import SQLAlchemyError
import traceback

@app.exception_handler(SQLAlchemyError)
async def sqlalchemy_exception_handler(request: Request, exc: SQLAlchemyError):
    import traceback
    err = traceback.format_exc()
    logger.error(f"Database error on {request.url.path}: {exc}\n{err}")
    if IS_PRODUCTION:
        content = {"detail": "An internal database error occurred.", "type": "database_error"}
    else:
        content = {"detail": f"Database error on {request.url.path}: {str(exc)}", "type": "database_error", "trace": err}
    return JSONResponse(
        status_code=500,
        content=content
    )

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    import traceback
    err = traceback.format_exc()
    logger.error(f"Unhandled exception on {request.url.path}: {err}")
    if IS_PRODUCTION:
        content = {"detail": "An unexpected server error occurred.", "type": "internal_error"}
    else:
        content = {"detail": f"An unexpected error occurred: {str(exc)}", "type": "internal_error", "trace": err}
    return JSONResponse(
        status_code=500,
        content=content
    )

app.include_router(recruiters.router, prefix="/recruiters", tags=["Recruiters"])
app.include_router(companies.router, prefix="/companies", tags=["Companies"])
app.include_router(vendors.router, prefix="/vendors", tags=["Vendors"])
app.include_router(candidates.router, prefix="/candidates", tags=["Candidates"])
app.include_router(submissions.router, prefix="/submissions", tags=["Submissions"])
app.include_router(analytics.router, prefix="/analytics", tags=["Analytics"])
from .routes import admin_devices, sentinel
app.include_router(admin_devices.router, prefix="/admin/devices", tags=["Admin Devices"])
app.include_router(admin.router, prefix="/admin", tags=["Admin"])
app.include_router(notifications.router)
app.include_router(visitor_analytics.router, prefix="/admin/visitor-analytics", tags=["Visitor Analytics"])
app.include_router(sentinel.router, prefix="/sentinel", tags=["Sentinel"])
app.include_router(auth.router, prefix="/auth", tags=["Auth"])
app.include_router(accounts.router, prefix="/accounts", tags=["Accounts"])
app.include_router(extension.router, tags=["Extension"])  # /recruiters/extension/*
app.include_router(staging.router)
app.include_router(actions.router, prefix="/actions", tags=["Actions"])
app.include_router(updates.router)
app.include_router(ai.router, prefix="/ai", tags=["AI"])
app.include_router(campaigns.router, prefix="/campaigns", tags=["Campaigns"])
app.include_router(harvester.router, prefix="/api", tags=["Autonomous Spider"])
app.include_router(users.router, prefix="/users", tags=["Users"])
from .routes import system
app.include_router(system.router, prefix="/system", tags=["System Controls"])
from .routes import mailintel
app.include_router(mailintel.router, prefix="/mailintel", tags=["MailIntel"])
app.include_router(mailintel.router, prefix="/api/mailintel", tags=["MailIntel"])
from .routes import email_intel
app.include_router(email_intel.router)
from .routes import enrichment
app.include_router(enrichment.router)
from .routes import talent_pools
app.include_router(talent_pools.router)
from .routes import domain_health
app.include_router(domain_health.router)
from .routes import knowledge
app.include_router(knowledge.router)
from .routes import scout_nodes
app.include_router(scout_nodes.router)
from .routes import scout_updates
app.include_router(scout_updates.router)
from .routes import mcp
app.include_router(mcp.router)
from .routes import harness
app.include_router(harness.router, prefix="/harness", tags=["Platform Automation Harness"])
app.include_router(harness.router, prefix="/api/harness", tags=["Platform Automation Harness"])

@app.get("/download/scout/windows", tags=["Scout Auto-Update & Fleet"])
@app.get("/api/download/scout/windows", tags=["Scout Auto-Update & Fleet"])
def public_download_scout_windows(
    request: Request,
    channel: str = "stable",
    db: Session = Depends(get_db),
):
    """
    Stable Public Download Endpoint: /download/scout/windows
    Dynamically resolves to the current production release from the database registry.
    """
    from .routes.scout_updates import download_latest_installer
    return download_latest_installer(channel=channel, request=request, db=db)

from .routes import scout_dead_letter
app.include_router(scout_dead_letter.router)
from .routes import scout_contributors
app.include_router(scout_contributors.router)
from .routes import data_quality
app.include_router(data_quality.router)
from .routes import data_intelligence
app.include_router(data_intelligence.router)
from .routes import scout_install
app.include_router(scout_install.router)
from .routes import scout_learning
app.include_router(scout_learning.router)
from .routes import api_keys
app.include_router(api_keys.router)
from .routes import outlook_feedback
app.include_router(outlook_feedback.router, prefix="/api")
app.include_router(outlook_feedback.router)
app.include_router(system_windows.router)
app.include_router(system_windows.router, prefix="/api")
from .routes import teams_daily
app.include_router(teams_daily.router)
app.include_router(teams_daily.router, prefix="/api")
from .routes import campaign_priority_intelligence
app.include_router(campaign_priority_intelligence.router)



@app.get("/")
def root():
    return {"message": "TalentOps AI is running", "docs": "/docs"}

import subprocess

try:
    _GIT_HASH = subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], text=True).strip()
except Exception:
    commit = os.environ.get("RENDER_GIT_COMMIT", "unknown")
    if commit != "unknown":
        commit = commit[:7]
    _GIT_HASH = commit

@app.get("/api/v1/version")
@app.get("/version")
async def get_version():
    return JSONResponse(
        content={"version": _GIT_HASH},
        headers={"Cache-Control": "public, max-age=60"}
    )


@app.get("/ping")
async def ping():
    return {"status": "ok"}

@app.get("/api/sentry/status")
@app.get("/sentry/status")
async def sentry_status():
    return {
        "status": "healthy",
        "sentry_enabled": is_sentry_active(),
        "environment": os.getenv("ENV", "development"),
        "version": _GIT_HASH,
    }

@app.get("/sentry-debug")
async def trigger_sentry_debug():
    division_by_zero = 1 / 0
    return {"result": division_by_zero}

@app.get("/api/security/sentinel-status")
async def get_security_sentinel_status():
    return security_sentinel.get_status()


import asyncio
from datetime import datetime, timedelta, timezone

def _do_sweep():
    try:
        from .database import SessionLocal
        from .models.campaigns import EmailLog, EmailLogStatus, CampaignRecruiter, CampaignRecruiterStatus, Campaign, CampaignStatus
        
        with SessionLocal() as db:
            # 90s (not 30s): a bridge batch of 25 emails takes ~15-30s to send + report,
            # and /bridge/tasks resets sending_at on dispatch. 30s caused false timeouts
            # on emails that Outlook actually sent, triggering duplicate retries.
            stuck_cutoff = datetime.now(timezone.utc) - timedelta(seconds=90)
            stuck_logs = db.query(EmailLog).filter(
                EmailLog.status == EmailLogStatus.sending.value,
                EmailLog.sending_at < stuck_cutoff
            ).all()
            
            campaign_ids_to_check = set()
            for log in stuck_logs:
                log.status = EmailLogStatus.failed.value
                log.error_message = "Outlook Bridge timeout (>90s)"
                log.failed_at = datetime.now(timezone.utc)
                campaign_ids_to_check.add(log.campaign_id)
                
                recipient = db.query(CampaignRecruiter).filter(CampaignRecruiter.campaign_recruiter_id == log.campaign_recruiter_id).first()
                if recipient:
                    recipient.retry_count += 1
                    recipient.last_error = "Outlook Bridge timeout"
                    if recipient.retry_count >= recipient.max_retries:
                        recipient.status = CampaignRecruiterStatus.failed.value
                    else:
                        recipient.status = CampaignRecruiterStatus.retrying.value
                        
            db.commit()
            
            for cid in campaign_ids_to_check:
                retrying_count = db.query(CampaignRecruiter).filter(
                    CampaignRecruiter.campaign_id == cid,
                    CampaignRecruiter.status == CampaignRecruiterStatus.retrying.value,
                ).count()
                if retrying_count:
                    # The in-memory worker queue may be gone after a restart or
                    # a bridge timeout. Return retries to Pending so the normal
                    # campaign manager can pick them up deterministically.
                    db.query(CampaignRecruiter).filter(
                        CampaignRecruiter.campaign_id == cid,
                        CampaignRecruiter.status == CampaignRecruiterStatus.retrying.value,
                    ).update({"status": CampaignRecruiterStatus.pending.value}, synchronize_session=False)
                non_terminal = db.query(CampaignRecruiter).filter(
                    CampaignRecruiter.campaign_id == cid,
                    ~CampaignRecruiter.status.in_([
                        CampaignRecruiterStatus.sent.value,
                        CampaignRecruiterStatus.failed.value,
                        CampaignRecruiterStatus.cancelled.value,
                        CampaignRecruiterStatus.delivered.value,
                        CampaignRecruiterStatus.opened.value,
                        CampaignRecruiterStatus.replied.value,
                        CampaignRecruiterStatus.bounced.value
                    ])
                ).count()
                if non_terminal == 0:
                    campaign = db.query(Campaign).filter(Campaign.campaign_id == cid).first()
                    if campaign and campaign.status == CampaignStatus.active.value:
                        campaign.status = CampaignStatus.completed.value
            db.commit()

            active_campaign_ids = {
                cid for cid in campaign_ids_to_check
                if db.query(Campaign.status).filter(Campaign.campaign_id == cid).scalar() == CampaignStatus.active.value
            }
            return active_campaign_ids
    except Exception as e:
        import logging
        logging.getLogger(__name__).error(f"Error in timeout sweep: {e}")
    return set()

async def timeout_stuck_emails_sweep():
    while True:
        try:
            await asyncio.sleep(15)
            restart_ids = await asyncio.to_thread(_do_sweep)
            if restart_ids:
                from .services.send_engine import start_campaign
                for campaign_id in restart_ids:
                    asyncio.create_task(start_campaign(campaign_id))
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.error(f"Error in timeout stuck emails sweep task: {e}")
            await asyncio.sleep(5)


async def discovery_batch_processor_loop():
    """Periodic background runner for the Discovery Staging Batch Intelligence Engine."""
    await asyncio.sleep(15)  # Wait for server startup and initial health checks to complete
    while True:
        try:
            from .database import SessionLocal
            from .services.discovery_processor import run_batch_processor
            def _do_batch():
                with SessionLocal() as db:
                    return run_batch_processor(db, limit=100)
            await asyncio.to_thread(_do_batch)
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.error(f"Error in discovery batch processor background loop: {e}")
        await asyncio.sleep(30)


@app.on_event("startup")
async def startup_event():
    from .services.release_notification_service import (
        ensure_release_notification_schema,
        publish_release_notification,
    )
    await asyncio.to_thread(ensure_release_notification_schema, engine)
    await asyncio.to_thread(publish_release_notification, _GIT_HASH)
    # ── Asyncio Proactor Connection Reset Filter (Silences WinError 10054 noise from browser/client disconnects) ──
    try:
        loop = asyncio.get_running_loop()
        _orig_handler = loop.get_exception_handler()

        def _custom_asyncio_exception_handler(l, context):
            exc = context.get("exception")
            msg = context.get("message", "")
            full = f"{type(exc).__name__ if exc else ''} {str(exc)} {msg}".lower()
            if any(k in full for k in ["connectionreseterror", "10054", "forcibly closed", "_call_connection_lost"]):
                return
            if _orig_handler:
                _orig_handler(l, context)
            else:
                l.default_exception_handler(context)

        loop.set_exception_handler(_custom_asyncio_exception_handler)
    except Exception as eh_err:
        logger.debug("[STARTUP] Custom asyncio exception handler note: %s", eh_err)

    # ── MemorySentinel Watchdog (prevents Render 512MB Linux OOM crashes) ──
    try:
        from .core.memory_sentinel import memory_sentinel
        memory_sentinel.start()
        logger.info("[STARTUP] MemorySentinel watchdog active (monitoring cgroup RAM & glibc arenas)")
    except Exception as mem_err:
        logger.warning("[STARTUP] MemorySentinel initialization warning: %s", mem_err)

    # ── Zombie Headless Browser Cleanup (prevents RAM accumulation across restarts) ──
    try:
        import subprocess
        result = subprocess.run(
            ["taskkill", "/F", "/IM", "chrome-headless-shell.exe", "/T"],
            capture_output=True, text=True, timeout=10
        )
        if "SUCCESS" in (result.stdout or ""):
            logger.warning("[STARTUP] Killed orphaned chrome-headless-shell zombie processes from previous session")
        # Also clean up stale Playwright temp profile directories
        import shutil, glob
        stale_profiles = glob.glob(os.path.join(os.environ.get("TEMP", ""), "playwright_chromiumdev_profile-*"))
        for p in stale_profiles:
            try:
                shutil.rmtree(p, ignore_errors=True)
            except Exception:
                pass
        if stale_profiles:
            logger.info("[STARTUP] Cleaned %d stale Playwright temp profiles", len(stale_profiles))
    except Exception as e:
        logger.debug("[STARTUP] Headless zombie cleanup skipped: %s", e)

    if ENABLE_SYNC_MANAGER and not (os.getenv("RENDER") or os.getenv("RENDER_SERVICE_ID")):
        from .services.sync_layer import sync_manager
        sync_manager.start()
    
    async def _async_background_init():
        # Delay background tasks by 5 seconds to ensure port 8000 binds and health checks pass with 0 latency
        await asyncio.sleep(5.0)
        try:
            if "sqlite" not in str(engine.url):
                await asyncio.to_thread(_ensure_core_schema, engine)
        except Exception as _bg_schema_err:
            logger.warning("Background core schema verification note: %s", _bg_schema_err)
        from .services.send_engine import restart_active_campaigns
        from .services.sentinel_engine import sentinel_engine
        from .services.quality_engine import quality_engine
        from .services.sync_engine import sync_engine_loop
        from .services.email_verification_engine import verification_engine
        from .services.data_filler_engine import data_filler_engine
        from .database import engine

        is_cloud_web = bool(os.getenv("RENDER") or os.getenv("RENDER_SERVICE_ID"))
        cloud_credit_saver = is_cloud_web and os.getenv("ENABLE_CLOUD_BACKGROUND_WORKERS", "").lower() not in ("1", "true", "yes")
        if cloud_credit_saver:
            logger.info(
                "[CREDIT-SAVER] Render cloud mode active: keeping Site, Campaigns, Search & Recruiters online; "
                "halting non-essential background crawlers/enrichers to preserve >=25 days/month Neon & Render credits."
            )

        # Start background async tasks (keep campaign timeout sweep; halt heavy sync/discovery on cloud web)
        if ENABLE_TIMEOUT_SWEEP:
            asyncio.create_task(timeout_stuck_emails_sweep())
        if ENABLE_SYNC_ENGINE and not cloud_credit_saver:
            asyncio.create_task(sync_engine_loop())
        if ENABLE_DISCOVERY_LOOP and not cloud_credit_saver:
            asyncio.create_task(discovery_batch_processor_loop())

        # Start Automated Daily Snapshot & Backup Engine (local/worker nodes; Render uses ephemeral disk)
        if not cloud_credit_saver or os.getenv("ENABLE_CLOUD_BACKUPS", "").lower() in ("1", "true", "yes"):
            from .services.backup_service import backup_service
            asyncio.create_task(backup_service.run_daily_backup_loop())
        else:
            logger.info("[CREDIT-SAVER] Skipping ephemeral Render backup loop.")

        # Start Campaign Priority Intelligence & Cross-Entity Validation Engine (local/worker only)
        if not cloud_credit_saver:
            from .services.campaign_priority_intelligence_service import campaign_priority_service
            asyncio.create_task(campaign_priority_service.run_background_loop())

        try:
            await restart_active_campaigns()
            from .routes.campaigns import recover_queued_launches
            await recover_queued_launches()
        except Exception as e:
            logger.warning(f"Restart active campaigns note: {e}")

        if not cloud_credit_saver:
            if ENABLE_SENTINEL_ENGINE:
                sentinel_engine.start()
            if ENABLE_QUALITY_ENGINE:
                quality_engine.start()
            if ENABLE_EMAIL_VERIFICATION_ENGINE:
                verification_engine.start()
            if ENABLE_DATA_FILLER_ENGINE:
                data_filler_engine.start()

        # Seed default Scout release if not present (non-blocking)
        def _seed_scout_release():
            try:
                from sqlalchemy.orm import Session as StartupSession
                from .models.update_models import ScoutRelease
                from .routes.scout_updates import (
                    DEFAULT_RELEASE_VERSION,
                    DEFAULT_DOWNLOAD_URL,
                    DEFAULT_SHA256,
                    DEFAULT_SIZE,
                    DEFAULT_MINIMUM_VERSION,
                )
                with StartupSession(engine) as seed_db:
                    existing_rel = seed_db.query(ScoutRelease).filter(ScoutRelease.version == DEFAULT_RELEASE_VERSION).first()
                    if not existing_rel:
                        seed_rel = ScoutRelease(
                            version=DEFAULT_RELEASE_VERSION,
                            channel="stable",
                            minimum_version=DEFAULT_MINIMUM_VERSION,
                            mandatory=False,
                            download_url=DEFAULT_DOWNLOAD_URL,
                            sha256=DEFAULT_SHA256,
                            size_bytes=DEFAULT_SIZE,
                            release_notes=f"Official production release of TalentOps Scout Desktop v{DEFAULT_RELEASE_VERSION}.",
                            status="ACTIVE",
                            rollout_percentage=100,
                            is_current=True,
                            is_public=True,
                            artifact="TalentOpsScoutSetup.exe",
                            artifact_url=DEFAULT_DOWNLOAD_URL,
                            installer_url=DEFAULT_DOWNLOAD_URL,
                        )
                        seed_db.add(seed_rel)
                        seed_db.commit()
                        logger.info("Successfully seeded canonical Scout release v%s into database.", DEFAULT_RELEASE_VERSION)
            except Exception as seed_err:
                logger.warning("Scout release seed check note: %s", seed_err)

        asyncio.create_task(asyncio.to_thread(_seed_scout_release))

        # Warm up recruiter store, Directory company index, and OLAP sidecar in background thread (non-blocking)
        def _warm_olap():
            if os.getenv("RENDER") or os.getenv("RENDER_SERVICE_ID"):
                logger.info("Render cloud instance detected: skipping startup OLAP heavy warmup to conserve container RAM and WAN egress.")
                return
            try:
                from .services.recruiter_store import recruiter_store
                recruiter_store._ensure_loaded()
                try:
                    from .database import SessionLocal
                    from .routes.analytics import _get_pg_company_directory_index, companies_search
                    from .routes.recruiters import _get_company_search_index
                    from fastapi import Response
                    with SessionLocal() as warm_db:
                        _get_company_search_index(warm_db)
                        _get_pg_company_directory_index(warm_db)
                        companies_search(Response(), q=None, state=None, min_recruiters=1, limit=199, skip=0, db=warm_db, current_user=None)
                        companies_search(Response(), q=None, state=None, min_recruiters=0, limit=100, skip=0, db=warm_db, current_user=None)
                except Exception as dir_warm_err:
                    logger.debug("Directory warm-up note: %s", dir_warm_err)
                from .olap_sidecar import olap_sidecar
                olap_sidecar.refresh(0, force=True)
                logger.info("Background OLAP & Directory cache pre-warmed successfully.")
            except Exception as ex:
                logger.warning("Background OLAP warm-up note: %s", ex)

        asyncio.create_task(asyncio.to_thread(_warm_olap))

        # Launch Autonomous Profile Sweeper (local/worker nodes; halted on cloud web credit-saver)
        if not cloud_credit_saver:
            try:
                from .services.autonomous_profile_sweeper import autonomous_sweeper
                autonomous_sweeper.start()
                logger.info("Autonomous Profile Sweeper started successfully (18:00 - 04:00 daily schedule).")
            except Exception as sweeper_err:
                logger.warning("Autonomous Profile Sweeper initialization warning: %s", sweeper_err)

            # Launch WebHarvest Autonomous Web Discovery Engine
            try:
                from .services.web_harvest_engine import web_harvest_engine
                web_harvest_engine.start()
                logger.info("WebHarvest Autonomous Web Discovery Engine started (proactive web profile discovery).")
            except Exception as harvest_err:
                logger.warning("WebHarvest engine initialization warning: %s", harvest_err)

        # Launch Offline Harvest Buffer + Render Watchdog (Desktop only, skip on Render)
        try:
            if not (os.getenv("RENDER") or os.getenv("RENDER_SERVICE_ID")):
                from .services.offline_buffer import offline_buffer
                offline_buffer.start_watchdog()
            pending = offline_buffer.get_pending_count()
            if pending > 0:
                logger.info(
                    "Offline Harvest Buffer: %d profiles pending flush from previous session — "
                    "watchdog will auto-flush when Render is confirmed online.", pending
                )
            else:
                logger.info("Offline Harvest Buffer + Render Watchdog started (zero-data-loss mode active).")
        except Exception as offline_err:
            logger.warning("Offline Harvest Buffer initialization warning: %s", offline_err)

        # Launch Sequence Scheduler (Multi-Touch Email Sequence Step Advancement)
        try:
            from .services.sequence_scheduler import sequence_scheduler
            await sequence_scheduler.start()
            logger.info("Sequence Scheduler started (multi-touch step advancement every 60s).")
        except Exception as seq_err:
            logger.warning("Sequence Scheduler initialization warning: %s", seq_err)

        # Launch Perpetual Engine Immunity Sentinel (local/worker nodes; halted on cloud web credit-saver)
        if not cloud_credit_saver:
            try:
                from .services.engine_immunity_sentinel import engine_immunity_sentinel
                engine_immunity_sentinel.start()
                logger.info("Perpetual Engine Immunity Sentinel active (24/7 self-healing and anti-stagnation).")
            except Exception as sentinel_err:
                logger.warning("Engine Immunity Sentinel initialization warning: %s", sentinel_err)

        # Permanent Autonomous Campaign Auto-Naming from Dominant Company
        def _auto_name_past_campaigns():
            try:
                from .database import SessionLocal
                from .services.corporate_intel_enricher import auto_name_unnamed_campaigns
                with SessionLocal() as db:
                    renamed = auto_name_unnamed_campaigns(db)
                    if renamed > 0:
                        logger.info("[CAMPAIGNS] Auto-named %d previously unnamed campaigns to dominant companies.", renamed)
            except Exception as e:
                logger.debug("[CAMPAIGNS] Auto-naming campaigns startup note: %s", e)

        if not cloud_credit_saver:
            asyncio.create_task(asyncio.to_thread(_auto_name_past_campaigns))

        # Permanent Autonomous Outlook Delivery Feedback & NDR Bounce Watcher Sentinel
        try:
            from .services.outlook_feedback_service import outlook_feedback_watcher
            outlook_interval = 300 if cloud_credit_saver else 20
            outlook_feedback_watcher.start_background_loop(interval_seconds=outlook_interval)
            logger.info(
                "Outlook Feedback Watcher active (autonomous NDR & bounce detection every %ds with 120s settling).",
                outlook_interval,
            )
        except Exception as ofb_err:
            logger.warning("Outlook Feedback Watcher initialization warning: %s", ofb_err)

        # Permanent Autonomous Database Synchronizer & Resource Guardian (local/worker only; halted on cloud web credit-saver)
        if not cloud_credit_saver:
            try:
                from .services.database_synchronizer import database_synchronizer
                database_synchronizer.start_background_loop(interval_seconds=1800)
                logger.info("Database Synchronizer active (autonomous database-wide enrichment every 30m).")
            except Exception as sync_err:
                logger.warning("Database Synchronizer initialization warning: %s", sync_err)

            # ── Resource Guardian (Render keep-alive + DB housekeeping + Tavily budget) ──
            try:
                import sys as _sys
                _repo = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
                if _repo not in _sys.path:
                    _sys.path.insert(0, _repo)
                from resource_guardian import resource_guardian as _rg
                _rg.start()
                logger.info("[STARTUP] ResourceGuardian active: Render keep-alive + DB housekeeping + Tavily budget guard.")
            except Exception as rg_err:
                logger.warning("[STARTUP] ResourceGuardian initialization warning: %s", rg_err)

        logger.info("Background tasks initialized successfully.")

    asyncio.create_task(_async_background_init())

@app.on_event("shutdown")
async def shutdown_event():
    try:
        from .core.memory_sentinel import memory_sentinel
        memory_sentinel.stop()
    except Exception:
        pass
    try:
        from .services.autonomous_profile_sweeper import autonomous_sweeper
        autonomous_sweeper.stop()
    except Exception:
        pass
    try:
        from .services.web_harvest_engine import web_harvest_engine
        web_harvest_engine.stop()
    except Exception:
        pass
    try:
        from .services.sync_layer import sync_manager
        sync_manager.stop()
    except Exception:
        pass
    try:
        from .services.quality_engine import quality_engine
        quality_engine.stop()
    except Exception:
        pass
    try:
        from .services.sentinel_engine import sentinel_engine
        sentinel_engine.stop()
    except Exception:
        pass
    try:
        from .services.offline_buffer import offline_buffer
        offline_buffer.stop_watchdog()
    except Exception:
        pass
    try:
        from .services.email_verification_engine import verification_engine
        verification_engine.stop()
    except Exception:
        pass
    try:
        from .services.data_filler_engine import data_filler_engine
        data_filler_engine.stop()
    except Exception:
        pass
    try:
        from .services.enrichment_service import enrichment_engine
        enrichment_engine.stop()
    except Exception:
        pass
    try:
        from .services.sequence_scheduler import sequence_scheduler
        import asyncio
        asyncio.get_event_loop().run_until_complete(sequence_scheduler.stop())
    except Exception:
        pass
    try:
        from .services.outlook_feedback_service import outlook_feedback_watcher
        outlook_feedback_watcher.stop()
    except Exception:
        pass
    try:
        from .services.database_synchronizer import database_synchronizer
        database_synchronizer.stop()
    except Exception:
        pass
    
    # Cleanly release leader advisory lock connection
    bg_conn = getattr(app.state, "bg_task_conn", None)
    if bg_conn:
        try:
            bg_conn.execute(text("SELECT pg_advisory_unlock(83726491)"))
        except Exception:
            pass
        try:
            bg_conn.close()
            logger.info("Released leader lock connection.")
        except Exception:
            pass

    # ── Headless Browser Cleanup (Prevents Zombie chrome-headless-shell processes) ──
    try:
        from .services.dynamic_scraper_worker import dynamic_scraper_worker
        dynamic_scraper_worker.shutdown()
        logger.info("DynamicScraperWorker browser shut down cleanly.")
    except Exception:
        pass
    try:
        from .services.search_xray_harvester import search_xray_harvester
        search_xray_harvester._shutdown_browser()
        logger.info("SearchXRayHarvester browser shut down cleanly.")
    except Exception:
        pass

from .routes import health
app.include_router(health.router, prefix="/health", tags=["System Health"])
app.include_router(bridge.router, prefix="/bridge", tags=["Bridge"])
app.include_router(bridge.router, prefix="/api/bridge", tags=["Bridge"])
