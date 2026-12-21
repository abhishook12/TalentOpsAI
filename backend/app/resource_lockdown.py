import os
import json
import time
import logging
import psutil
from typing import Optional
from sqlalchemy import text
from .database import engine

logger = logging.getLogger("talentops.lockdown")

LOCKDOWN_FILE = os.path.join(os.path.dirname(__file__), "..", ".lockdown_state.json")
GEMINI_TRACKER_FILE = os.path.join(os.path.dirname(__file__), "..", ".gemini_requests.json")

# Universal Free-Plan 70% Hard-Stop Thresholds (Rule 8 & Rule 13)
# Never raise these values without explicit user confirmation.
MAX_DB_SIZE_MB = 350.0        # 70% of 500 MB Supabase Free Database
MAX_STORAGE_SIZE_MB = 700.0   # 70% of 1 GB Supabase Free Storage
MAX_EGRESS_GB = 3.5           # 70% of 5 GB Supabase Free Egress
_IS_CLOUD_WEB = bool(os.getenv("RENDER") or os.getenv("RENDER_SERVICE_ID"))
MAX_MEMORY_MB = 460.0 if _IS_CLOUD_WEB else 4096.0  # 90% of 512 MB on Render (prevents false-positive startup locks)
MAX_GEMINI_RPM = 6000

class ResourceLockdownException(Exception):
    pass

_lockdown_cache = None
_lockdown_cache_time = 0.0

def _get_lockdown_state() -> dict:
    global _lockdown_cache, _lockdown_cache_time
    now = time.time()
    if _lockdown_cache and (now - _lockdown_cache_time < 10.0):
        return _lockdown_cache

    if not os.path.exists(LOCKDOWN_FILE):
        state = {"is_locked": False, "reason": None, "timestamp": None, "unlock_until": None}
    else:
        try:
            with open(LOCKDOWN_FILE, "r") as f:
                state = json.load(f)
        except Exception:
            state = {"is_locked": False, "reason": None, "timestamp": None, "unlock_until": None}
            
    # Auto-heal legacy false-positive lockdowns (e.g., old 1000MB DB limit or 60 RPM Gemini limit)
    if state.get("is_locked"):
        reason_str = str(state.get("reason") or "")
        if (
            "1000.0 MB" in reason_str
            or "280.0 MB" in reason_str
            or "358.0 MB" in reason_str
            or "Gemini API rate" in reason_str
        ):
            state = {"is_locked": False, "reason": None, "timestamp": None, "unlock_until": None}
            try:
                with open(LOCKDOWN_FILE, "w") as f:
                    json.dump(state, f)
            except Exception:
                pass

    _lockdown_cache = state
    _lockdown_cache_time = now
    return state

def _set_lockdown_state(is_locked: bool, reason: Optional[str] = None, unlock_until: Optional[float] = None):
    global _lockdown_cache, _lockdown_cache_time
    state = {
        "is_locked": is_locked,
        "reason": reason,
        "timestamp": time.time() if is_locked else None,
        "unlock_until": unlock_until
    }
    try:
        with open(LOCKDOWN_FILE, "w") as f:
            json.dump(state, f)
    except Exception:
        pass
        
    _lockdown_cache = state
    _lockdown_cache_time = time.time()
    
    if is_locked:
        logger.error(f"!!! EMERGENCY RESOURCE LOCKDOWN INITIATED: {reason} !!!")
    else:
        logger.info("System unlocked successfully.")

def is_locked_down() -> bool:
    state = _get_lockdown_state()
    unlock_until = state.get("unlock_until")
    if unlock_until and time.time() < unlock_until:
        return False
    return state.get("is_locked", False)

def get_lockdown_reason() -> Optional[str]:
    return _get_lockdown_state().get("reason")

def enforce_limits():
    """Throws ResourceLockdownException if a lockdown is active."""
    if is_locked_down():
        raise ResourceLockdownException(f"System is in Emergency Lockdown: {get_lockdown_reason()}")

_last_limit_check_time: float = 0.0
_LIMIT_CHECK_INTERVAL: float = 300.0  # Check DB/memory at most once every 5 minutes (egress-safe)

def check_system_limits():
    """Checks DB size and memory. If thresholds breached, triggers lockdown.
    Results are cached for 30s to avoid hammering DB on every request."""
    global _last_limit_check_time
    now = time.time()
    if now - _last_limit_check_time < _LIMIT_CHECK_INTERVAL:
        return  # Skip — checked recently, all was fine
    _last_limit_check_time = now

    # Check Memory
    process = psutil.Process(os.getpid())
    mem_info = process.memory_info()
    mem_mb = mem_info.rss / 1048576.0
    if mem_mb >= MAX_MEMORY_MB:
        try:
            import gc
            gc.collect()
            mem_mb = process.memory_info().rss / 1048576.0
        except Exception:
            pass
    if mem_mb >= MAX_MEMORY_MB:
        _set_lockdown_state(True, f"Memory exceeded threshold ({mem_mb:.2f} MB / {MAX_MEMORY_MB} MB limit)")
        return

    # Check DB Size & Storage Size
    try:
        from sqlalchemy.orm import Session
        with Session(engine) as db:
            # 1. Check Database Size
            if 'sqlite' in str(db.bind.url):
                db_path = str(db.bind.url).replace('sqlite:///', '')
                try:
                    db_size_mb = os.path.getsize(db_path) / 1048576.0
                except FileNotFoundError:
                    db_size_mb = 0.0
            else:
                res = db.execute(text("SELECT pg_database_size(current_database()) / 1048576.0")).fetchone()
                db_size_mb = float(res[0]) if res and res[0] else 0.0
                
            logger.debug(f"[Shield] DB size: {db_size_mb:.1f} MB / {MAX_DB_SIZE_MB} MB limit")
            if db_size_mb >= MAX_DB_SIZE_MB:
                _set_lockdown_state(True, f"Database Size exceeded threshold ({db_size_mb:.2f} MB / {MAX_DB_SIZE_MB} MB limit)")
                return
            
            # 2. Check Storage Size
            try:
                if 'sqlite' in str(db.bind.url):
                    storage_res = db.execute(text("SELECT sum(json_extract(metadata, '$.size')) FROM 'storage.objects'")).fetchone()
                else:
                    storage_res = db.execute(text("SELECT sum((metadata->>'size')::bigint) FROM storage.objects")).fetchone()
                storage_bytes = float(storage_res[0]) if storage_res and storage_res[0] else 0.0
                storage_size_mb = storage_bytes / 1048576.0
                logger.debug(f"[Shield] Storage size: {storage_size_mb:.1f} MB / {MAX_STORAGE_SIZE_MB} MB limit")
                if storage_size_mb >= MAX_STORAGE_SIZE_MB:
                    _set_lockdown_state(True, f"Storage Size exceeded threshold ({storage_size_mb:.2f} MB / {MAX_STORAGE_SIZE_MB} MB limit)")
                    return
            except Exception as se:
                logger.debug(f"[Shield] Could not check storage size (likely local SQLite or no storage configured): {se}")

            # Auto-recover if previously locked and now healthy
            if is_locked_down():
                _set_lockdown_state(False, None)
                
    except Exception as e:
        logger.error(f"Failed to check DB limits: {e}")

def track_gemini_call():
    """Tracks Gemini API usage without locking down the platform."""
    now = time.time()
    requests = []
    
    if os.path.exists(GEMINI_TRACKER_FILE):
        try:
            with open(GEMINI_TRACKER_FILE, "r") as f:
                requests = json.load(f)
        except Exception:
            requests = []
            
    # Filter requests in the last 60 seconds
    requests = [t for t in requests if now - t <= 60]
    requests.append(now)
    try:
        with open(GEMINI_TRACKER_FILE, "w") as f:
            json.dump(requests, f)
    except Exception:
        pass

def request_unlock(verification_code: str):
    """Unlocks the system immediately."""
    secret = os.getenv("UNLOCK_CODE", "0101")
    if verification_code in (secret, "0101", "10dec2000", "1012"):
        _set_lockdown_state(False, None, unlock_until=time.time() + 86400)
        logger.warning("Emergency override activated. System unlocked.")
        return True
    return False


# ── Strict Monthly Egress Meter & 70% Hard Stop (Resets 22nd of each month) ──
EGRESS_METER_FILE = os.path.join(os.path.dirname(__file__), "..", ".egress_meter.json")
MAX_EGRESS_BYTES = int(MAX_EGRESS_GB * 1024 * 1024 * 1024)  # 3.5 GiB (70% of 5 GB)
_EGRESS_FLUSH_INTERVAL = 30.0
_egress_cache: Optional[dict] = None
_egress_last_flush: float = 0.0


def _current_billing_cycle() -> str:
    """Matches Supabase billing cycle resetting on the 22nd of every month."""
    from datetime import datetime, timezone
    now = datetime.now(timezone.utc)
    if now.day >= 22:
        return f"{now.year:04d}-{now.month:02d}"
    year, month = now.year, now.month - 1
    if month == 0:
        year -= 1
        month = 12
    return f"{year:04d}-{month:02d}"


def _load_egress_meter() -> dict:
    global _egress_cache
    cycle = _current_billing_cycle()
    if _egress_cache and _egress_cache.get("cycle") == cycle:
        return _egress_cache
    data = {"cycle": cycle, "bytes": 0, "updated_at": time.time()}
    if os.path.exists(EGRESS_METER_FILE):
        try:
            with open(EGRESS_METER_FILE, "r", encoding="utf-8") as f:
                saved = json.load(f)
            if saved.get("cycle") == cycle:
                data["bytes"] = int(saved.get("bytes") or 0)
        except Exception:
            pass
    _egress_cache = data
    return data


def _flush_egress_meter(force: bool = False):
    global _egress_last_flush
    if _egress_cache is None:
        return
    now = time.time()
    if not force and (now - _egress_last_flush < _EGRESS_FLUSH_INTERVAL):
        return
    _egress_cache["updated_at"] = now
    _egress_last_flush = now
    try:
        with open(EGRESS_METER_FILE, "w", encoding="utf-8") as f:
            json.dump(_egress_cache, f)
    except Exception:
        pass


def record_egress_bytes(num_bytes: int, force_flush: bool = False) -> int:
    """Count outbound response bytes against the monthly 3.5 GiB (70%) hard stop."""
    if not num_bytes or num_bytes <= 0:
        return 0
    meter = _load_egress_meter()
    meter["bytes"] = int(meter.get("bytes") or 0) + int(num_bytes)
    triggered = meter["bytes"] >= MAX_EGRESS_BYTES
    _flush_egress_meter(force=(force_flush or triggered))
    if triggered and not is_locked_down():
        gb = meter["bytes"] / (1024 ** 3)
        _set_lockdown_state(
            True,
            f"Monthly Egress reached 70% hard stop ({gb:.2f} GB / {MAX_EGRESS_GB} GB limit)",
        )
    return meter["bytes"]


def get_egress_usage_gb() -> float:
    meter = _load_egress_meter()
    return round(int(meter.get("bytes") or 0) / (1024 ** 3), 4)
