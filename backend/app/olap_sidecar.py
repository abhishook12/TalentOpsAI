"""Truthful data-quality aggregates with a Parquet-first, PostgreSQL fallback."""
import logging
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict

logger = logging.getLogger("talentops.olap")
DIRECT_STATE_SOURCES = ("state_column", "recruiter_state_col", "abbreviation_exact_match")


class MemoryOLAPSidecar:
    _instance = None
    _cached_data_quality: Dict[int, Dict[str, Any]] = {}
    _last_sync_time: Dict[int, float] = {}
    _sync_ttl = 60
    _refresh_lock = threading.Lock()
    _is_refreshing = False

    @classmethod
    def get_instance(cls):
        if cls._instance is None:
            cls._instance = cls()
        return cls._instance

    @staticmethod
    def _payload(source, healthy, reason, metrics, *, stale=False):
        return {**metrics, "data_source": source, "source_healthy": healthy, "is_stale": stale,
                "degraded_reason": reason, "generated_at": datetime.now(timezone.utc).isoformat(),
                "metrics": metrics}

    @staticmethod
    def _metrics_from_row(row):
        total, emails, phones, companies, known, states, review, unknown, explicit, inferred, unprovenanced = [int(value or 0) for value in row]
        return {
            "total_recruiters": total, "states_covered": states,
            "quality_score": round((emails * .4 + phones * .2 + companies * .2 + known * .2) / total * 100, 1) if total else None,
            "duplicate_risk_count": None,
            "email_coverage": round(emails / total * 100, 1) if total else 0,
            "phone_coverage": round(phones / total * 100, 1) if total else 0,
            "company_coverage": round(companies / total * 100, 1) if total else 0,
            "state_coverage": round(known / total * 100, 1) if total else 0,
            "needs_review_percent": round(review / total * 100, 1) if total else 0,
            "missing_email_count": total - emails, "missing_phone_count": total - phones,
            "missing_company_count": total - companies, "missing_state_count": unknown,
            "needs_review_count": review, "known_state_count": known,
            "explicit_state_count": explicit, "inferred_state_count": inferred,
            "unprovenanced_state_count": unprovenanced, "unknown_state_count": unknown,
        }

    @staticmethod
    def _aggregate_sql():
        direct = ", ".join(repr(source) for source in DIRECT_STATE_SOURCES)
        return f"""
            SELECT COUNT(*),
                COUNT(*) FILTER (WHERE email IS NOT NULL AND email != ''),
                COUNT(*) FILTER (WHERE phone IS NOT NULL AND phone != ''),
                COUNT(*) FILTER (WHERE company_id IS NOT NULL),
                COUNT(*) FILTER (WHERE state IS NOT NULL AND TRIM(state) != ''),
                COUNT(DISTINCT state) FILTER (WHERE state IS NOT NULL AND TRIM(state) != ''),
                COUNT(*) FILTER (WHERE needs_review = true),
                COUNT(*) FILTER (WHERE state IS NULL OR TRIM(state) = ''),
                COUNT(*) FILTER (WHERE state IS NOT NULL AND TRIM(state) != '' AND state_source IN ({direct})),
                COUNT(*) FILTER (WHERE state IS NOT NULL AND TRIM(state) != '' AND state_source IS NOT NULL AND TRIM(state_source) != '' AND state_source NOT IN ({direct})),
                COUNT(*) FILTER (WHERE state IS NOT NULL AND TRIM(state) != '' AND (state_source IS NULL OR TRIM(state_source) = ''))
            FROM recruiters
        """

    def _from_parquet(self):
        from .services.recruiter_store import recruiter_store
        recruiter_store._ensure_loaded()
        if recruiter_store._conn is None:
            raise RuntimeError("Parquet connection is unavailable")
        row = recruiter_store._conn.execute(self._aggregate_sql()).fetchone()
        if row is None:
            raise RuntimeError("Parquet aggregate returned no result")
        return self._metrics_from_row(row)

    def _from_postgres(self):
        from .database import SessionLocal
        from sqlalchemy import text
        with SessionLocal() as db:
            row = db.execute(text(self._aggregate_sql())).fetchone()
        if row is None:
            raise RuntimeError("PostgreSQL aggregate returned no result")
        return self._metrics_from_row(row)

    def refresh(self, user_id: int, force: bool = False):
        now = time.time()
        cached = self._cached_data_quality.get(user_id)
        if cached and not force and now - self._last_sync_time.get(user_id, 0) < self._sync_ttl:
            return cached
        try:
            result = self._payload("parquet", True, None, self._from_parquet())
        except Exception as parquet_error:
            logger.warning("Data-quality Parquet aggregate unavailable: %s", parquet_error)
            try:
                result = self._payload("postgres", False,
                    "Parquet analytics mirror is unavailable. Metrics are from live PostgreSQL.",
                    self._from_postgres())
            except Exception as postgres_error:
                logger.error("Data-quality PostgreSQL fallback unavailable: %s", postgres_error)
                result = self._payload("unavailable", False,
                    "Analytics sources are unavailable. No quality metrics are shown.", {})
        self._cached_data_quality[user_id] = result
        self._cached_data_quality[0] = result
        self._last_sync_time[user_id] = now
        self._last_sync_time[0] = now
        return result

    def _background_refresh(self, user_id):
        with self._refresh_lock:
            if self._is_refreshing:
                return
            self._is_refreshing = True
        try:
            self.refresh(user_id, force=True)
        finally:
            with self._refresh_lock:
                self._is_refreshing = False

    def get_data_quality(self, user_id: int):
        cached = self._cached_data_quality.get(user_id) or self._cached_data_quality.get(0)
        if cached:
            if time.time() - self._last_sync_time.get(user_id, 0) >= self._sync_ttl:
                threading.Thread(target=self._background_refresh, args=(user_id,), daemon=True).start()
                return {**cached, "is_stale": True}
            return cached
        return self.refresh(user_id)

    def invalidate(self, user_id=None):
        if user_id is None:
            self._last_sync_time.clear()
        else:
            self._last_sync_time[user_id] = 0


olap_sidecar = MemoryOLAPSidecar.get_instance()
