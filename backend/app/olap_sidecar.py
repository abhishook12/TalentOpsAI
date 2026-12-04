"""Cached analytics for the measured recruiter population and operational database."""
import logging
import threading
import time

from .services.recruiter_state_metrics import get_recruiter_metrics, invalidate_recruiter_metrics

logger = logging.getLogger("talentops.olap")


def _operational_metrics():
    from sqlalchemy import text
    from .database import SessionLocal
    from .resource_lockdown import _get_lockdown_state

    state = _get_lockdown_state()
    result = {"is_locked_down": state.get("is_locked", False), "lockdown_reason": state.get("reason"),
              "total_companies": None, "database_size": None, "storage_size": None}
    with SessionLocal() as db:
        queries = {"total_companies": "SELECT COUNT(*) FROM companies"}
        if db.get_bind().dialect.name == "postgresql":
            queries.update({
                "database_size": "SELECT pg_size_pretty(pg_database_size(current_database()))",
                "storage_size": "SELECT COALESCE(SUM((metadata->>'size')::bigint), 0) FROM storage.objects",
            })
        for field, sql in queries.items():
            try:
                value = db.execute(text(sql)).scalar_one()
                result[field] = f"{value / 1048576:.2f} MB" if field == "storage_size" else value
            except Exception as exc:
                db.rollback()
                logger.warning("Operational metric %s unavailable: %s", field, type(exc).__name__)
    return result


class MemoryOLAPSidecar:
    _instance = None
    _sync_ttl = 60

    def __init__(self):
        self._operational = {}
        self._next_refresh = 0.0
        self._lock = threading.Lock()

    @classmethod
    def get_instance(cls):
        if cls._instance is None:
            cls._instance = cls()
        return cls._instance

    def refresh(self, user_id: int, force: bool = False):
        if force:
            invalidate_recruiter_metrics()
        # These aggregate views cover the global recruiter catalogue for all callers.
        profiles = get_recruiter_metrics()
        with self._lock:
            if force or time.monotonic() >= self._next_refresh:
                try:
                    self._operational = _operational_metrics()
                except Exception as exc:
                    logger.warning("Operational metrics unavailable: %s", type(exc).__name__)
                self._next_refresh = time.monotonic() + self._sync_ttl
            source = profiles["data_source"]
            available = profiles["state_distribution"] is not None
            metrics = {**self._operational, **profiles}
            reasons = {
                "unavailable": "No readable local recruiter snapshot.",
                "local_archive": "Using cached recruiter archive shards.",
                "sqlite": "Using the configured local SQLite database.",
            }
            return {**metrics, "metrics": metrics if available else {},
                    "source_healthy": available and not profiles["is_stale"],
                    "degraded_reason": "Showing the last available snapshot." if profiles["is_stale"] else reasons.get(source)}

    def get_data_quality(self, user_id: int):
        return self.refresh(user_id)

    def invalidate(self, user_id=None):
        invalidate_recruiter_metrics()
        with self._lock:
            self._next_refresh = 0.0


olap_sidecar = MemoryOLAPSidecar.get_instance()
