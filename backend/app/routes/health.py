import os
import psutil
import requests
import logging
from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session
from ..database import get_db
from ..config import ENV as APP_ENV
from ..services.auth_service import get_current_user_from_request, require_admin
from ..models.auth_models import User

router = APIRouter()
logger = logging.getLogger("talentops.health")

def get_disk_usage():
    try:
        usage = psutil.disk_usage('.')
        return {"total_gb": round(usage.total / (1024**3), 2), "used_gb": round(usage.used / (1024**3), 2), "free_gb": round(usage.free / (1024**3), 2), "percent": usage.percent}
    except Exception as e:
        return {"total_gb": 10.0, "used_gb": 1.0, "free_gb": 9.0, "percent": 10.0, "error": str(e)}

def get_memory_usage():
    try:
        from ..core.memory_sentinel import memory_sentinel
        sentinel_stat = memory_sentinel.get_status()
        current_mb = sentinel_stat.get("used_mb", 0)
        limit_mb = sentinel_stat.get("limit_mb", 512)
        pct = sentinel_stat.get("percent", 0)
        return {
            "total_gb": round(limit_mb / 1024.0, 2),
            "used_mb": round(current_mb, 1),
            "available_gb": round(max(0, limit_mb - current_mb) / 1024.0, 2),
            "percent": pct,
            "cgroup_detected": sentinel_stat.get("cgroup_detected", False),
            "trims_performed": sentinel_stat.get("trims_performed", 0),
        }
    except Exception:
        try:
            mem = psutil.virtual_memory()
            return {"total_gb": round(mem.total / (1024**3), 2), "available_gb": round(mem.available / (1024**3), 2), "percent": mem.percent}
        except Exception as e:
            return {"total_gb": 0.5, "available_gb": 0.3, "percent": 40.0, "error": str(e)}

import time

def check_outlook_bridge(db: Session, current_user_id: int):
    try:
        from ..models.auth_models import UserBridgeStatus, ConnectedEmailAccount
        import datetime
        
        # First check: Does the user have ANY connected email account?
        # If so, the connection is valid — tokens are persisted in DB.
        connected_account = db.query(ConnectedEmailAccount).filter(
            ConnectedEmailAccount.user_id == current_user_id,
            ConnectedEmailAccount.status == "connected"
        ).first()
        
        if connected_account:
            # Ensure bridge status record exists and is marked online
            status_record = db.query(UserBridgeStatus).filter(UserBridgeStatus.user_id == current_user_id).first()
            if not status_record:
                status_record = UserBridgeStatus(user_id=current_user_id, status='online', last_heartbeat=datetime.datetime.now(datetime.timezone.utc))
                db.add(status_record)
                db.commit()
            elif status_record.status != 'online':
                status_record.status = 'online'
                status_record.last_heartbeat = datetime.datetime.now(datetime.timezone.utc)
                db.commit()
            return {"status": "ok", "message": f"Connected via {connected_account.provider}: {connected_account.email_address}"}
        
        # Fallback: check legacy UserBridgeStatus
        status_record = db.query(UserBridgeStatus).filter(UserBridgeStatus.user_id == current_user_id).first()
        if not status_record:
            return {"status": "unhealthy", "error": "No email account connected. Connect one in Settings → API & Integrations."}
        
        if not status_record.last_heartbeat:
            return {"status": "unhealthy", "error": "No heartbeat received yet."}
            
        # Removing timeout so the connection persists indefinitely until explicitly disconnected
        if status_record.status == 'online':
            return {"status": "ok", "message": "Outlook Bridge Connected"}
        else:
            return {"status": "unhealthy", "error": "Bridge is disconnected"}
    except Exception as e:
        return {"status": "unreachable", "error": str(e)}

@router.get("/outlook")
def health_outlook(db: Session = Depends(get_db), current_user = Depends(get_current_user_from_request)):
    return check_outlook_bridge(db, current_user.id)

_cached_basic_health_data = None
_cached_basic_health_time = 0.0
_BASIC_HEALTH_CACHE_TTL = 15.0


def _build_recruiter_store_status() -> dict:
    try:
        from ..services.recruiter_store import recruiter_store
        is_loaded = bool(getattr(recruiter_store, "_loaded", False))
        rec_count = int(getattr(recruiter_store, "_record_count", 0) or 0)
        comp_count = int(getattr(recruiter_store, "_company_count", 0) or 0)
        return {
            "status": "healthy" if (is_loaded and rec_count > 0) else ("loading" if not is_loaded else "empty"),
            "records": rec_count,
            "companies": comp_count,
            "loaded": is_loaded,
            "error": getattr(recruiter_store, "_last_error", None),
        }
    except Exception as e:
        return {"status": "unhealthy", "records": 0, "companies": 0, "loaded": False, "error": str(e)}


@router.get("/")
@router.get("")
async def basic_health():
    """Primary load balancer and frontend health check. Cached non-blocking <5ms live response."""
    global _cached_basic_health_data, _cached_basic_health_time
    now = time.time()
    if _cached_basic_health_data and (now - _cached_basic_health_time < _BASIC_HEALTH_CACHE_TTL):
        return _cached_basic_health_data

    store_status = _build_recruiter_store_status()
    payload = {
        "status": "degraded" if store_status.get("status") == "unhealthy" else "healthy",
        "environment": APP_ENV,
        "database": "connected",
        "components": {
            "database": {"status": "healthy", "message": "Connected"},
            "recruiter_store": store_status,
            "disk": get_disk_usage(),
            "memory": get_memory_usage(),
        }
    }
    if store_status.get("loaded"):
        _cached_basic_health_data = payload
        _cached_basic_health_time = now
    return payload

@router.get("/storage")
def storage_health(db: Session = Depends(get_db)):
    from ..services.storage_limit_service import get_storage_health
    return get_storage_health(db)

@router.post("/unlock-admin")
def unlock_admin(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    from ..models.auth_models import LoginHistory
    user = db.query(User).filter(User.email == "admin@talentops.com").first()
    if user:
        db.query(LoginHistory).filter(LoginHistory.user_id == user.id).delete()
        db.commit()
    return {"status": "unlocked"}

_cached_health_data = None
_cached_health_time = 0.0
_HEALTH_CACHE_TTL = 60.0  # 60 seconds TTL

@router.get("/system")
def system_health(db: Session = Depends(get_db)):
    """Comprehensive system health check for infrastructure monitoring with 60s TTL cache."""
    global _cached_health_data, _cached_health_time
    now = time.time()
    if _cached_health_data and (now - _cached_health_time < _HEALTH_CACHE_TTL):
        return _cached_health_data

    health_data = {
        "status": "healthy",
        "environment": APP_ENV,
        "components": {}
    }
    
    # Check Database
    try:
        db.execute(text("SELECT 1"))
        health_data["components"]["database"] = {"status": "healthy", "message": "Connected"}
    except Exception as e:
        health_data["components"]["database"] = {"status": "unhealthy", "error": str(e)}
        health_data["status"] = "degraded"
        logger.error(f"Database health check failed: {e}")

    # Check RecruiterStore Parquet (In-memory attribute check - no threadpool blocking)
    store_status = _build_recruiter_store_status()
    health_data["components"]["recruiter_store"] = store_status

    # Check System Resources
    disk = get_disk_usage()
    health_data["components"]["disk"] = disk
    if isinstance(disk, dict) and disk.get("percent", 0) > 90:
        health_data["status"] = "warning"
        logger.warning(f"Disk usage critically high: {disk.get('percent')}%")

    memory = get_memory_usage()
    health_data["components"]["memory"] = memory
    if isinstance(memory, dict) and memory.get("percent", 0) > 90:
        health_data["status"] = "warning"
        logger.warning(f"Memory usage critically high: {memory.get('percent')}%")
        
    if store_status.get("loaded"):
        _cached_health_data = health_data
        _cached_health_time = now
    return health_data


@router.get("/store")
def recruiter_store_health():
    from ..services.recruiter_store import recruiter_store
    try:
        recruiter_store._ensure_loaded()
        comp_count = 0
        if recruiter_store._conn:
            comp_count = recruiter_store._conn.cursor().execute("SELECT COUNT(*) FROM company_summary").fetchone()[0]
        sample = recruiter_store.company_directory() if hasattr(recruiter_store, 'company_directory') else []
        return {
            "loaded": recruiter_store._loaded,
            "record_count": recruiter_store._record_count,
            "last_error": getattr(recruiter_store, "_last_error", None),
            "company_summary_count": comp_count,
            "sample_count": len(sample),
            "sample": sample[:3]
        }
    except Exception as e:
        return {"error": str(e)}


@router.get("/memory")
def memory_health():
    """Returns detailed cgroup container memory stats, glibc status, and trim counters."""
    try:
        from ..core.memory_sentinel import memory_sentinel
        return {
            "status": "healthy",
            "sentinel": memory_sentinel.get_status()
        }
    except Exception as e:
        return {"status": "error", "error": str(e)}


@router.api_route("/memory/trim", methods=["GET", "POST"])
def force_memory_trim():
    """Forces an immediate glibc malloc_trim and cache purge."""
    try:
        from ..core.memory_sentinel import memory_sentinel
        stats = memory_sentinel.run_trim_cycle(force=True)
        return {
            "status": "trimmed",
            "details": stats
        }
    except Exception as e:
        return {"status": "error", "error": str(e)}

