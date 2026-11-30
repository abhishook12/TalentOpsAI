"""TalentOps AI - Sentry Real-Time Error & Security Monitoring Core.

Provides zero-overhead runtime crash protection, security exploit alerts,
intelligent alert-storm deduplication, and strict PII redaction to protect
candidate data and recruiter credentials.
"""

import os
import time
import hashlib
import logging
from typing import Any, Dict, Optional

logger = logging.getLogger("talentops.sentry")

_SENTRY_INITIALIZED = False

# Cooldown cache for duplicate errors: error_key -> last_sent_timestamp
_RECENT_ERRORS: Dict[str, float] = {}
_ERROR_COOLDOWN_SECONDS = 300.0  # 5 minutes suppression per identical error signature


def _is_benign_noise(event: Dict[str, Any], hint: Dict[str, Any]) -> bool:
    """Detects benign system, network, transient file collisions, and client-abort errors
    that should NOT trigger Sentry email alerts.
    """
    # 1. Collect all textual representations from hint and event
    text_blobs = []

    # A. Hint exc_info
    if hint and "exc_info" in hint and hint["exc_info"]:
        exc_type, exc_val, _ = hint["exc_info"]
        if exc_type is not None:
            text_blobs.append(getattr(exc_type, "__name__", str(exc_type)))
            text_blobs.append(str(exc_val))

    # B. Hint log_record
    if hint and "log_record" in hint and hint["log_record"]:
        rec = hint["log_record"]
        try:
            text_blobs.append(rec.getMessage())
        except Exception:
            pass
        if getattr(rec, "exc_text", None):
            text_blobs.append(str(rec.exc_text))

    # C. Event exceptions list
    exceptions = event.get("exception", {}).get("values", [])
    for exc in exceptions:
        text_blobs.append(exc.get("type", ""))
        text_blobs.append(exc.get("value", ""))

    # D. Event logentry (standard Python logging output captured by Sentry)
    logentry = event.get("logentry", {})
    if isinstance(logentry, dict):
        text_blobs.append(logentry.get("formatted", ""))
        text_blobs.append(logentry.get("message", ""))

    # E. Top-level event message
    if event.get("message"):
        text_blobs.append(str(event.get("message")))

    full_text = " ".join(t for t in text_blobs if t).lower()

    # 2. Check for benign network, proactor, socket, or client-abort noise
    benign_signatures = [
        # Windows Proactor client connection resets (client closed browser tab or refreshed)
        "connectionreseterror",
        "10054",
        "forcibly closed by the remote host",
        "_call_connection_lost",
        "_proactorbasepipetransport",
        # Starlette / FastAPI streaming client disconnects
        "clientdisconnect",
        # Asyncio clean cancellations
        "cancellederror",
        # Windows memory-mapped file collisions & file locks
        "1224",
        "user-mapped section",
        "winerror 32",
        "being used by another process",
        # Transient disk space and I/O capacity limits
        "winerror 112",
        "there is not enough space on the disk",
        "no space left on device",
        "errno 28",
        "disk full",
        # Transient socket bind conflicts during fast supervisor reload
        "winerror 10048",
        "only one usage of each socket address",
        # Transient crawler / scraper network timeouts & TLS glitches
        "curl: (28)",
        "curl: (56)",
        "curl: (35)",
        "curl: (92)",
        "operation timed out",
        # Transient parquet read collisions during active delta update
        "tprotocolexception: invalid data",
        # Frontend layout observation loop noise
        "resizeobserver loop",
        # Transient DNS resolution and network dropouts
        "getaddrinfo failed",
        "11001",
        "name or service not known",
        "temporary failure in name resolution",
    ]

    for sig in benign_signatures:
        if sig in full_text:
            return True

    # 3. Check request status if 4xx (client errors: 401, 403, 404, 429 are expected auth/input gates)
    req = event.get("request", {})
    status_code = req.get("status_code")
    if status_code:
        try:
            if 400 <= int(status_code) < 500:
                return True
        except (ValueError, TypeError):
            pass

    return False


def _is_duplicate_storm(event: Dict[str, Any]) -> bool:
    """Suppresses duplicate error alerts to prevent flooding inboxes with repetitive email storms.
    Maintains a 5-minute cooldown window per distinct error fingerprint.
    """
    now = time.time()

    # Clean up expired entries in cooldown cache
    expired_keys = [k for k, ts in _RECENT_ERRORS.items() if now - ts > _ERROR_COOLDOWN_SECONDS]
    for k in expired_keys:
        _RECENT_ERRORS.pop(k, None)

    # Derive stable fingerprint signature from exception, logentry, or message
    sig_parts = []
    exceptions = event.get("exception", {}).get("values", [])
    if exceptions:
        for exc in exceptions:
            sig_parts.append(f"{exc.get('type')}:{exc.get('value')}")
    else:
        # Check logentry formatted or message
        logentry = event.get("logentry", {})
        log_fmt = logentry.get("formatted") or logentry.get("message") if isinstance(logentry, dict) else None
        if log_fmt:
            sig_parts.append(str(log_fmt))
        elif event.get("message"):
            sig_parts.append(str(event.get("message")))
        else:
            # Stable fallback: logger name + level (NEVER use random event_id which defeated deduplication)
            sig_parts.append(f"{event.get('logger', 'talentops')}:{event.get('level', 'error')}")

    sig_str = "|".join(sig_parts)
    sig_hash = hashlib.md5(sig_str.encode("utf-8", errors="ignore")).hexdigest()

    last_sent = _RECENT_ERRORS.get(sig_hash)
    if last_sent and (now - last_sent < _ERROR_COOLDOWN_SECONDS):
        logger.debug("Sentry deduplication suppressed duplicate error alert [%s] (cooldown active)", sig_hash[:8])
        return True

    _RECENT_ERRORS[sig_hash] = now
    return False


def _scrub_sensitive_event(event: Dict[str, Any], hint: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Strict Security & Privacy Redactor & Alert-Storm Suppressor:
    1. Filters benign connection resets and client aborts.
    2. Suppresses repetitive error storms (5-minute deduplication window).
    3. Scrubs all authorization headers, cookies, passwords, API keys,
       and candidate PII (phones, unhashed tokens) before transmission.
    """
    try:
        # A. Filter benign network noise
        if _is_benign_noise(event, hint):
            return None

        # B. Suppress duplicate alert storms
        if _is_duplicate_storm(event):
            return None

        # C. Scrub request headers
        req = event.get("request", {})
        if "headers" in req and isinstance(req["headers"], dict):
            for h in ["authorization", "cookie", "set-cookie", "x-api-key", "proxy-authorization"]:
                for key in list(req["headers"].keys()):
                    if key.lower() == h:
                        req["headers"][key] = "[REDACTED_SECURITY_HEADER]"

        # D. Scrub query parameters
        if "query_string" in req and isinstance(req["query_string"], str):
            for secret_param in ["token", "secret", "password", "key"]:
                if secret_param in req["query_string"].lower():
                    req["query_string"] = "[REDACTED_QUERY_PARAMS]"
                    break

        # E. Scrub breadcrumbs
        breadcrumbs = event.get("breadcrumbs", {})
        if isinstance(breadcrumbs, dict) and "values" in breadcrumbs:
            for b in breadcrumbs["values"]:
                data = b.get("data", {})
                if isinstance(data, dict):
                    for k in list(data.keys()):
                        if any(s in k.lower() for s in ["password", "secret", "token", "auth", "phone", "email"]):
                            data[k] = "[REDACTED]"

        # F. Strip user identifiers unless explicit non-sensitive ID
        user = event.get("user")
        if isinstance(user, dict):
            if "email" in user:
                email_parts = str(user["email"]).split("@")
                if len(email_parts) == 2:
                    user["email"] = f"{email_parts[0][:1]}***@{email_parts[1]}"
                else:
                    user["email"] = "[REDACTED]"
            if "ip_address" in user:
                user["ip_address"] = "[MASKED_IP]"

    except Exception as scrub_err:
        logger.debug("Sentry scrubbing error (non-fatal): %s", scrub_err)

    return event


def init_sentry() -> bool:
    """Initialize Sentry SDK if SENTRY_DSN environment variable is present."""
    global _SENTRY_INITIALIZED
    
    try:
        from dotenv import load_dotenv
        load_dotenv()
        base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
        load_dotenv(os.path.join(base_dir, ".env"))
        load_dotenv(os.path.join(base_dir, "..", ".env"))
    except Exception:
        pass

    dsn = os.getenv("SENTRY_DSN", "").strip()
    if not dsn:
        logger.info("ℹ️ Sentry DSN not provided; running with local exception logging.")
        return False

    try:
        import sentry_sdk
        from sentry_sdk.integrations.fastapi import FastApiIntegration
        from sentry_sdk.integrations.sqlalchemy import SqlalchemyIntegration

        env = os.getenv("ENV", "development").lower()
        traces_rate = float(os.getenv("SENTRY_TRACES_SAMPLE_RATE", "0.2"))

        sentry_sdk.init(
            dsn=dsn,
            environment=env,
            traces_sample_rate=traces_rate,
            profiles_sample_rate=0.05,
            send_default_pii=False,
            before_send=_scrub_sensitive_event,
            integrations=[
                FastApiIntegration(),
                SqlalchemyIntegration(),
            ],
            release=f"talentops-backend@{os.getenv('APP_VERSION', '1.1.0')}",
        )
        _SENTRY_INITIALIZED = True
        logger.info("🛡️ Sentry active: Real-time runtime crash radar & alert storm suppressor online (env: %s)", env)
        return True
    except Exception as e:
        logger.error("Failed to initialize Sentry SDK: %s", e)
        return False


def is_sentry_active() -> bool:
    return _SENTRY_INITIALIZED


def capture_exception(exc: Exception, tags: Optional[Dict[str, str]] = None) -> Optional[str]:
    """Capture exception to Sentry if active; otherwise log locally."""
    if _SENTRY_INITIALIZED:
        try:
            import sentry_sdk
            if tags:
                for k, v in tags.items():
                    sentry_sdk.set_tag(k, v)
            return sentry_sdk.capture_exception(exc)
        except Exception as e:
            logger.warning("Error forwarding exception to Sentry: %s", e)
    logger.exception("TalentOps Unhandled Exception: %s", exc)
    return None


def capture_security_alert(message: str, details: Optional[Dict[str, Any]] = None) -> None:
    """Send immediate security warning event to Sentry with rate-limiting."""
    logger.warning("🚨 SECURITY ALERT: %s - Details: %s", message, details)
    if _SENTRY_INITIALIZED:
        try:
            import sentry_sdk
            sentry_sdk.set_level("warning")
            with sentry_sdk.push_scope() as scope:
                scope.set_tag("security_incident", "true")
                if details:
                    for k, v in details.items():
                        scope.set_extra(k, v)
                sentry_sdk.capture_message(f"Security Alert: {message}", level="warning")
        except Exception as e:
            logger.warning("Failed to forward security alert to Sentry: %s", e)
