"""App configuration from environment variables."""
import os
import logging
import secrets

logger = logging.getLogger("talentops")

from dotenv import load_dotenv
load_dotenv()

ENV = os.getenv("ENV", "development").lower()
IS_RENDER = bool(os.getenv("RENDER") or os.getenv("RENDER_SERVICE_ID") or os.getenv("RENDER_EXTERNAL_URL"))
IS_STAGING = ENV == "staging"
IS_PRODUCTION = (ENV in ("production", "prod") or IS_RENDER) and not IS_STAGING

# Never ship a reusable authentication secret or administrator password in source.
# A generated development secret is deliberately process-local: it is safe for local
# development and invalidates all sessions after a restart. Production is validated
# below and requires values supplied by the deployment environment.
JWT_SECRET = os.getenv("JWT_SECRET") or ("" if IS_PRODUCTION else secrets.token_urlsafe(48))
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "")
APP_PASSWORD = os.getenv("APP_PASSWORD") or ADMIN_PASSWORD
DEV_AUTO_VERIFY = os.getenv("DEV_AUTO_VERIFY", "true").lower() in ("1", "true", "yes", "on") and not IS_PRODUCTION

# Primary administrative identity. In production, this MUST be supplied via environment variable;
# no default fallback is permitted. In development, defaults safely to developer email.
PRIMARY_ADMIN_EMAIL = os.getenv("PRIMARY_ADMIN_EMAIL", "").lower().strip()
if not PRIMARY_ADMIN_EMAIL:
    if IS_PRODUCTION:
        raise RuntimeError("CRITICAL: PRIMARY_ADMIN_EMAIL must be explicitly configured in production environment variables.")
    PRIMARY_ADMIN_EMAIL = "abhishekjadon824@gmail.com"

def is_primary_admin(email: str | None) -> bool:
    """Returns True if the email matches the configured primary administrator."""
    if not email or not PRIMARY_ADMIN_EMAIL:
        return False
    return email.lower().strip() == PRIMARY_ADMIN_EMAIL


GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY")
TAVILY_API_KEY = os.environ.get("TAVILY_API_KEY")
TAVILY_API_KEYS = [k.strip() for k in os.environ.get("TAVILY_API_KEYS", "").split(",") if k.strip()]
HUNTER_API_KEY = os.environ.get("HUNTER_API_KEY")

GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.environ.get("GOOGLE_CLIENT_SECRET", "")
GOOGLE_REDIRECT_URI = os.environ.get("GOOGLE_REDIRECT_URI", "http://localhost:8000/bridge/google/callback")

DEVELOPMENT_LOCKDOWN = os.getenv("DEVELOPMENT_LOCKDOWN", "false").lower() in ("1", "true", "yes", "on")
FEATURE_PASTE_IMPORT = os.getenv("FEATURE_PASTE_IMPORT", "false").lower() in ("1", "true", "yes", "on")
FEATURE_CSV_IMPORT = os.getenv("FEATURE_CSV_IMPORT", "false").lower() in ("1", "true", "yes", "on")
FEATURE_EXCEL_IMPORT = os.getenv("FEATURE_EXCEL_IMPORT", "false").lower() in ("1", "true", "yes", "on")
FEATURE_OUTLOOK_LIBRARY = os.getenv("FEATURE_OUTLOOK_LIBRARY", "false").lower() in ("1", "true", "yes", "on")

# Bulk data engines rewrite the recruiter Parquet dataset. Keep them opt-in so a
# routine API restart can never begin a multi-million-row mutation job.
ENABLE_SENTINEL_ENGINE = os.getenv("ENABLE_SENTINEL_ENGINE", "false").lower() in ("1", "true", "yes", "on")
ENABLE_QUALITY_ENGINE = os.getenv("ENABLE_QUALITY_ENGINE", "false").lower() in ("1", "true", "yes", "on")
ENABLE_EMAIL_VERIFICATION_ENGINE = os.getenv("ENABLE_EMAIL_VERIFICATION_ENGINE", "false").lower() in ("1", "true", "yes", "on")
ENABLE_DATA_FILLER_ENGINE = os.getenv("ENABLE_DATA_FILLER_ENGINE", "false").lower() in ("1", "true", "yes", "on")
ENABLE_DISCOVERY_LOOP = os.getenv("ENABLE_DISCOVERY_LOOP", "false").lower() in ("1", "true", "yes", "on")
ENABLE_SYNC_ENGINE = os.getenv("ENABLE_SYNC_ENGINE", "false").lower() in ("1", "true", "yes", "on")
ENABLE_TIMEOUT_SWEEP = os.getenv("ENABLE_TIMEOUT_SWEEP", "false").lower() in ("1", "true", "yes", "on")
ENABLE_SYNC_MANAGER = os.getenv("ENABLE_SYNC_MANAGER", "false").lower() in ("1", "true", "yes", "on")

# WebHarvest Autonomous Web Discovery Engine
ENABLE_WEB_HARVEST = os.getenv("ENABLE_WEB_HARVEST", "true").lower() in ("1", "true", "yes", "on")
WEB_HARVEST_INTERVAL = int(os.getenv("WEB_HARVEST_INTERVAL", "300"))  # seconds between cycles
WEB_HARVEST_BATCH_SIZE = int(os.getenv("WEB_HARVEST_BATCH_SIZE", "10"))  # companies per cycle

# ── Geographic Enforcement ──────────────────────────────────────────────────────
# Controls the geographic filtering gate applied to all discovery pipelines.
# 90% of discovered candidates MUST be from North America.
# Remaining 10% may be from UK or South America ONLY. All other regions rejected.
GEO_FILTER_ENABLED = os.getenv("GEO_FILTER_ENABLED", "true").lower() in ("1", "true", "yes", "on")
GEO_NA_TARGET_PERCENT = int(os.getenv("GEO_NA_TARGET_PERCENT", "90"))
GEO_ALLOWED_REGIONS = [r.strip() for r in os.getenv("GEO_ALLOWED_REGIONS", "NORTH_AMERICA,UK,SOUTH_AMERICA").split(",") if r.strip()]
GEO_MIN_CONFIDENCE = float(os.getenv("GEO_MIN_CONFIDENCE", "0.3"))
GEO_REJECT_UNKNOWN = os.getenv("GEO_REJECT_UNKNOWN", "false").lower() in ("1", "true", "yes", "on")


SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM = os.getenv("SMTP_FROM", "noreply@talentops.ai")

# ── TalentOps Archive (Separate Supabase Archive Project — Server-Only) ──────
TALENTOPS_ARCHIVE_SUPABASE_URL = os.getenv("TALENTOPS_ARCHIVE_SUPABASE_URL", "").strip().rstrip("/")
TALENTOPS_ARCHIVE_SUPABASE_SERVICE_ROLE_KEY = os.getenv("TALENTOPS_ARCHIVE_SUPABASE_SERVICE_ROLE_KEY", "").strip()
TALENTOPS_ARCHIVE_SUPABASE_BUCKET = (
    os.getenv("TALENTOPS_ARCHIVE_SUPABASE_BUCKET")
    or os.getenv("TALENTOPS_ARCHIVE_BUCKET")
    or "talentops-archive"
).strip() or "talentops-archive"
TALENTOPS_ARCHIVE_MAX_RAW_UPLOAD_BYTES = int(os.getenv("TALENTOPS_ARCHIVE_MAX_RAW_UPLOAD_BYTES", str(50 * 1024 * 1024)))
TALENTOPS_ARCHIVE_MAX_OBJECT_BYTES = int(os.getenv("TALENTOPS_ARCHIVE_MAX_OBJECT_BYTES", str(25 * 1024 * 1024)))
# 70% of 1 GB Supabase Free Storage cap (700 MiB = 734,003,200 bytes)
TALENTOPS_ARCHIVE_MAX_BUCKET_BYTES = int(os.getenv("TALENTOPS_ARCHIVE_MAX_BUCKET_BYTES", str(700 * 1024 * 1024)))
TALENTOPS_ARCHIVE_SIGNED_URL_TTL_SECONDS = int(os.getenv("TALENTOPS_ARCHIVE_SIGNED_URL_TTL_SECONDS", "120"))

# ── Permanent 70% Supabase Free-Plan Hard-Stop Thresholds ─────────────────────
SUPABASE_HARD_STOP_RATIO = 0.70
SUPABASE_FREE_DB_LIMIT_BYTES = 500 * 1024 * 1024        # 0.5 GB (500 MiB)
SUPABASE_DB_HARD_STOP_BYTES = int(SUPABASE_FREE_DB_LIMIT_BYTES * SUPABASE_HARD_STOP_RATIO)       # 350 MiB
SUPABASE_FREE_EGRESS_LIMIT_BYTES = 5 * 1024 * 1024 * 1024  # 5 GB (5 GiB)
SUPABASE_EGRESS_HARD_STOP_BYTES = int(SUPABASE_FREE_EGRESS_LIMIT_BYTES * SUPABASE_HARD_STOP_RATIO)  # 3.5 GiB
SUPABASE_FREE_STORAGE_LIMIT_BYTES = 1 * 1024 * 1024 * 1024  # 1 GB (1 GiB)
SUPABASE_STORAGE_HARD_STOP_BYTES = int(SUPABASE_FREE_STORAGE_LIMIT_BYTES * SUPABASE_HARD_STOP_RATIO)  # 716.8 MiB
CORS_ORIGINS = [
    o.strip()
    for o in os.getenv(
        "CORS_ORIGINS",
        "https://talent-ops-ai.vercel.app,https://talent-ops-ai-staging.vercel.app,http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174,http://localhost:5175,http://127.0.0.1:5175,https://94334d6e-bbcd-4b1a-91a7-46d8884e20ea.lovableproject.com",
    ).split(",")
    if o.strip()
]

INSECURE_PLACEHOLDERS = {
    "replace-with-a-strong-random-32-plus-character-secret",
    "replace-with-a-strong-random-12-plus-character-password",
    "dev-jwt-secret-local",
    "1012",
    "Password123!",
    "admin123456",
}

if IS_PRODUCTION:
    if not os.getenv("PRIMARY_ADMIN_EMAIL") or not PRIMARY_ADMIN_EMAIL:
        raise RuntimeError("CRITICAL: PRIMARY_ADMIN_EMAIL must be explicitly configured in production environment variables.")
    if PRIMARY_ADMIN_EMAIL in INSECURE_PLACEHOLDERS or "@" not in PRIMARY_ADMIN_EMAIL:
        raise RuntimeError("Production PRIMARY_ADMIN_EMAIL must be a valid, secure corporate/administrator email.")
    if not os.getenv("JWT_SECRET") or len(JWT_SECRET) < 32:
        raise RuntimeError("Set a strong JWT_SECRET (32+ characters) in production.")
    if JWT_SECRET in INSECURE_PLACEHOLDERS:
        raise RuntimeError("Production JWT_SECRET cannot be an insecure placeholder or dev default.")
    if not os.getenv("ADMIN_PASSWORD") or len(ADMIN_PASSWORD) < 12:
        raise RuntimeError("Set a strong ADMIN_PASSWORD (12+ characters) in production.")
    if ADMIN_PASSWORD in INSECURE_PLACEHOLDERS:
        raise RuntimeError("Production ADMIN_PASSWORD cannot be an insecure placeholder or dev default.")
    db_url = os.getenv("DATABASE_URL", "")
    if not db_url or "localhost" in db_url or "127.0.0.1" in db_url:
        raise RuntimeError("DATABASE_URL must be configured with a secure remote database in production.")
else:
    if not os.getenv("JWT_SECRET") or not ADMIN_PASSWORD:
        logger.warning(
            "Using a process-local development JWT secret or no admin password. Set JWT_SECRET and ADMIN_PASSWORD in .env for persistent local logins."
        )
