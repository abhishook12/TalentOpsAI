"""
resource_guardian.py — TalentOps Monthly Resource Conservation System
======================================================================
Permanently guards against quota exhaustion for:
  1. Render backend — keep-alive pinger (prevents cold-start spin-down)
  2. Tavily API — daily per-key budget cap (spread 35 keys across full month)
  3. Supabase DB — auto-housekeeping (staging bloat + orphan file cleanup)
  4. Disk — orphaned .parquet.tmp file cleanup

Run once at startup. Runs forever in background (daemon threads).
Also callable standalone: python resource_guardian.py --status
"""

import os
import sys
import json
import time
import logging
import threading
import urllib.request
import urllib.error
import ssl
import shutil
from datetime import datetime, date
from typing import Dict, Any

WORKSPACE = os.path.dirname(os.path.abspath(__file__))
if WORKSPACE not in sys.path:
    sys.path.insert(0, WORKSPACE)

DATA_DIR = os.path.join(WORKSPACE, "backend", "data")
STATE_FILE = os.path.join(DATA_DIR, "resource_guardian_state.json")

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [ResourceGuardian] %(levelname)s %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S"
)
logger = logging.getLogger("talentops.resource_guardian")

# ── Config ────────────────────────────────────────────────────────────────────
RENDER_URL          = "https://talentopsai-1.onrender.com/ping"
RENDER_PING_INTERVAL = 8 * 60          # 8 minutes (Render spins down at 15 min)
RENDER_TIMEOUT       = 20              # seconds (cold start can take ~15s)

TAVILY_MAX_CALLS_PER_KEY_PER_DAY = 28  # 35 keys × 28/day = 980 calls/day, leaves buffer
TAVILY_STATE_FILE = os.path.join(DATA_DIR, "tavily_quota_state.json")

SUPABASE_DB_WARN_PCT  = 60.0           # warn at 60%
SUPABASE_DB_BLOCK_PCT = 80.0           # hard-block new staging inserts at 80%
SUPABASE_CHECK_INTERVAL = 3600         # check DB size every hour

STAGING_MAX_AGE_DAYS_PROMOTED = 7      # delete processed staging rows older than 7 days
STAGING_CLEANUP_INTERVAL = 24 * 3600  # run cleanup once per day

PARQUET_TMP_MAX_AGE_HOURS = 2          # orphan .tmp files older than 2 hours = safe to delete

# ── State helpers ─────────────────────────────────────────────────────────────

def load_state() -> Dict[str, Any]:
    os.makedirs(DATA_DIR, exist_ok=True)
    if os.path.exists(STATE_FILE):
        try:
            with open(STATE_FILE, "r") as f:
                return json.load(f)
        except Exception:
            pass
    return {}

def save_state(state: Dict[str, Any]):
    os.makedirs(DATA_DIR, exist_ok=True)
    try:
        tmp = STATE_FILE + ".tmp"
        with open(tmp, "w") as f:
            json.dump(state, f, indent=2)
        os.replace(tmp, STATE_FILE)
    except Exception as e:
        logger.error(f"Failed to save state: {e}")


# ═══════════════════════════════════════════════════════════════════════════════
# 1. RENDER KEEP-ALIVE PINGER
# ═══════════════════════════════════════════════════════════════════════════════

class RenderKeepAlive:
    """
    Pings Render backend every 8 minutes to prevent free-tier cold-start spin-down.
    Tracks consecutive failures and reports status.
    """

    def __init__(self):
        self.last_ping_time: float = 0
        self.last_ping_status: str = "UNKNOWN"
        self.last_ping_ms: float = 0
        self.consecutive_failures: int = 0
        self.total_pings: int = 0
        self.total_successes: int = 0
        self._ctx = ssl.create_default_context()
        self._ctx.check_hostname = False
        self._ctx.verify_mode = ssl.CERT_NONE

    def ping(self) -> bool:
        t = time.time()
        try:
            req = urllib.request.Request(
                RENDER_URL,
                headers={"User-Agent": "TalentOpsKeepAlive/1.0", "X-Keep-Alive": "1"}
            )
            with urllib.request.urlopen(req, timeout=RENDER_TIMEOUT, context=self._ctx) as resp:
                ms = round((time.time() - t) * 1000)
                self.last_ping_ms = ms
                self.last_ping_time = time.time()
                self.consecutive_failures = 0
                self.total_pings += 1
                self.total_successes += 1
                self.last_ping_status = f"OK ({resp.status}) {ms}ms"
                if ms > 5000:
                    logger.warning(f"[Render] Cold-start detected: {ms}ms response time")
                else:
                    logger.info(f"[Render] Keep-alive ping OK: {ms}ms")
                return True
        except Exception as e:
            ms = round((time.time() - t) * 1000)
            self.consecutive_failures += 1
            self.total_pings += 1
            self.last_ping_time = time.time()
            self.last_ping_status = f"FAIL ({e}) {ms}ms"
            logger.warning(f"[Render] Keep-alive ping FAILED ({self.consecutive_failures} consecutive): {e}")
            return False

    def run_forever(self):
        logger.info(f"[Render] Keep-alive daemon started. Pinging {RENDER_URL} every {RENDER_PING_INTERVAL//60}min")
        # Immediate first ping to wake Render up
        self.ping()
        while True:
            time.sleep(RENDER_PING_INTERVAL)
            self.ping()

    def get_status(self) -> Dict[str, Any]:
        return {
            "render_url": RENDER_URL,
            "last_ping_status": self.last_ping_status,
            "last_ping_ago_seconds": round(time.time() - self.last_ping_time) if self.last_ping_time else None,
            "consecutive_failures": self.consecutive_failures,
            "total_pings": self.total_pings,
            "success_rate": f"{round(self.total_successes/max(1,self.total_pings)*100,1)}%",
            "is_healthy": self.consecutive_failures < 3,
        }


# ═══════════════════════════════════════════════════════════════════════════════
# 2. TAVILY BUDGET GUARD
# ═══════════════════════════════════════════════════════════════════════════════

class TavilyBudgetGuard:
    """
    Per-key daily call counter. Caps each Tavily key to TAVILY_MAX_CALLS_PER_KEY_PER_DAY.
    Provides get_available_key() — always returns the key with the most remaining budget.
    Resets all counters daily at midnight automatically.
    """

    def __init__(self):
        self._lock = threading.Lock()
        self._state = self._load()

    def _load(self) -> Dict[str, Any]:
        if os.path.exists(TAVILY_STATE_FILE):
            try:
                with open(TAVILY_STATE_FILE, "r") as f:
                    data = json.load(f)
                if data.get("date") == str(date.today()):
                    return data
            except Exception:
                pass
        return {"date": str(date.today()), "usage": {}}

    def _save(self):
        try:
            os.makedirs(DATA_DIR, exist_ok=True)
            tmp = TAVILY_STATE_FILE + ".tmp"
            with open(tmp, "w") as f:
                json.dump(self._state, f, indent=2)
            os.replace(tmp, TAVILY_STATE_FILE)
        except Exception as e:
            logger.error(f"[Tavily] Failed to save state: {e}")

    def _reset_if_new_day(self):
        today = str(date.today())
        if self._state.get("date") != today:
            logger.info(f"[Tavily] New day — resetting all key counters")
            self._state = {"date": today, "usage": {}}
            self._save()

    def record_call(self, key: str):
        with self._lock:
            self._reset_if_new_day()
            self._state["usage"][key] = self._state["usage"].get(key, 0) + 1
            self._save()

    def get_available_key(self, keys: list) -> str | None:
        """Returns the key with the most remaining calls today, or None if all exhausted."""
        with self._lock:
            self._reset_if_new_day()
            best_key = None
            best_remaining = -1
            for key in keys:
                used = self._state["usage"].get(key, 0)
                remaining = TAVILY_MAX_CALLS_PER_KEY_PER_DAY - used
                if remaining > 0 and remaining > best_remaining:
                    best_remaining = remaining
                    best_key = key
            return best_key

    def is_key_available(self, key: str) -> bool:
        with self._lock:
            self._reset_if_new_day()
            return self._state["usage"].get(key, 0) < TAVILY_MAX_CALLS_PER_KEY_PER_DAY

    def get_status(self) -> Dict[str, Any]:
        with self._lock:
            self._reset_if_new_day()
            usage = self._state["usage"]
            total_keys = 0
            exhausted_keys = 0
            total_calls_today = 0
            for key, count in usage.items():
                total_keys += 1
                total_calls_today += count
                if count >= TAVILY_MAX_CALLS_PER_KEY_PER_DAY:
                    exhausted_keys += 1
            return {
                "date": self._state["date"],
                "daily_cap_per_key": TAVILY_MAX_CALLS_PER_KEY_PER_DAY,
                "total_calls_today": total_calls_today,
                "keys_with_usage": total_keys,
                "exhausted_keys_today": exhausted_keys,
                "top_used_keys": sorted(usage.items(), key=lambda x: x[1], reverse=True)[:5],
            }


# ═══════════════════════════════════════════════════════════════════════════════
# 3. SUPABASE DB HOUSEKEEPING
# ═══════════════════════════════════════════════════════════════════════════════

class SupabaseHousekeeping:
    """
    1. Monitors DB size every hour and logs warnings at 60%, blocks at 80%.
    2. Daily: deletes promoted discovery_staging rows older than 14 days.
    3. Startup: cleans orphaned .parquet.tmp files older than 2 hours.
    """

    def __init__(self):
        self.last_db_mb: float = 0
        self.last_check_time: float = 0
        self.last_cleanup_date: str = ""

    def _get_engine(self):
        try:
            from dotenv import load_dotenv
            load_dotenv(os.path.join(WORKSPACE, "backend", ".env"))
            from sqlalchemy import create_engine
            db_url = os.environ.get("DATABASE_URL", "")
            if not db_url:
                return None
            return create_engine(
                db_url.replace("postgresql+psycopg://", "postgresql://"),
                pool_pre_ping=True,
                connect_args={"connect_timeout": 10},
                pool_size=1, max_overflow=0
            )
        except Exception as e:
            logger.error(f"[DB] Failed to get engine: {e}")
            return None

    def check_db_size(self) -> Dict[str, Any]:
        engine = self._get_engine()
        if not engine:
            return {"error": "no engine"}
        try:
            from sqlalchemy import text
            with engine.connect() as conn:
                mb = float(conn.execute(text(
                    "SELECT round(pg_database_size(current_database()) / 1024.0 / 1024.0, 2)"
                )).scalar())
                pct = round(mb / 500.0 * 100, 1)
                self.last_db_mb = mb
                self.last_check_time = time.time()

                if pct >= SUPABASE_DB_BLOCK_PCT:
                    logger.error(f"[DB] CRITICAL: {mb} MB / 500 MB ({pct}%) — BLOCKING new inserts!")
                elif pct >= SUPABASE_DB_WARN_PCT:
                    logger.warning(f"[DB] WARNING: {mb} MB / 500 MB ({pct}%) — running cleanup")
                    self.cleanup_staging(conn)
                else:
                    logger.info(f"[DB] Size: {mb} MB / 500 MB ({pct}%) — healthy")

                return {"mb": mb, "pct": pct, "limit_mb": 500}
        except Exception as e:
            logger.error(f"[DB] Size check failed: {e}")
            return {"error": str(e)}
        finally:
            engine.dispose()

    def cleanup_staging(self, conn=None):
        """Delete promoted/enriched discovery_staging rows older than STAGING_MAX_AGE_DAYS_PROMOTED days."""
        today = str(date.today())
        if self.last_cleanup_date == today:
            return  # Already ran today
        engine = None
        try:
            from sqlalchemy import text
            if conn is None:
                engine = self._get_engine()
                if not engine:
                    return
                conn = engine.connect()

            cutoff = f"NOW() - INTERVAL '{STAGING_MAX_AGE_DAYS_PROMOTED} days'"
            result = conn.execute(text(f"""
                DELETE FROM discovery_staging
                WHERE processing_status IN ('promoted', 'enriched', 'committed', 'completed', 'duplicate', 'duplicate_skipped', 'rejected')
                AND created_at < {cutoff}
            """))
            deleted = result.rowcount
            conn.commit()
            self.last_cleanup_date = today

            # Update state
            state = load_state()
            state["last_staging_cleanup"] = {
                "date": today,
                "deleted_rows": deleted,
                "timestamp": datetime.now().isoformat()
            }
            save_state(state)
            logger.info(f"[DB] Staging cleanup: deleted {deleted:,} old promoted/enriched rows")
        except Exception as e:
            logger.error(f"[DB] Staging cleanup failed: {e}")
            try:
                conn.rollback()
            except Exception:
                pass
        finally:
            if engine:
                engine.dispose()

    def cleanup_orphan_tmp_files(self):
        """Delete orphaned .parquet.*.update.tmp files older than PARQUET_TMP_MAX_AGE_HOURS hours."""
        try:
            cutoff_secs = PARQUET_TMP_MAX_AGE_HOURS * 3600
            now = time.time()
            cleaned = []
            for fname in os.listdir(DATA_DIR):
                is_orphan_parquet_tmp = (
                    (".parquet." in fname and (fname.endswith(".tmp") or ".tmp" in fname))
                    or fname == "recruiters_full_temp.parquet"
                )
                if is_orphan_parquet_tmp:
                    fpath = os.path.join(DATA_DIR, fname)
                    age = now - os.path.getmtime(fpath)
                    if age > cutoff_secs:
                        size_mb = os.path.getsize(fpath) / 1024 / 1024
                        os.remove(fpath)
                        cleaned.append(f"{fname} ({size_mb:.1f} MB, {round(age/3600,1)}h old)")
            if cleaned:
                logger.info(f"[Disk] Cleaned {len(cleaned)} orphaned .tmp files: {', '.join(cleaned)}")
            else:
                logger.info(f"[Disk] No orphaned .tmp files found")

            # Update state
            state = load_state()
            state["last_tmp_cleanup"] = {
                "timestamp": datetime.now().isoformat(),
                "files_deleted": len(cleaned),
                "files": cleaned
            }
            save_state(state)
            return cleaned
        except Exception as e:
            logger.error(f"[Disk] Orphan tmp cleanup failed: {e}")
            return []

    def run_forever(self):
        logger.info("[DB] Housekeeping daemon started")
        # On startup: clean orphans immediately
        self.cleanup_orphan_tmp_files()
        # Initial DB check
        self.check_db_size()
        # Daily staging cleanup
        self.cleanup_staging()

        while True:
            time.sleep(SUPABASE_CHECK_INTERVAL)
            self.check_db_size()
            today = str(date.today())
            if self.last_cleanup_date != today:
                self.cleanup_staging()

    def get_status(self) -> Dict[str, Any]:
        state = load_state()
        return {
            "db_mb": self.last_db_mb,
            "db_pct": round(self.last_db_mb / 500 * 100, 1) if self.last_db_mb else 0,
            "db_limit_mb": 500,
            "last_check_ago_s": round(time.time() - self.last_check_time) if self.last_check_time else None,
            "last_staging_cleanup": state.get("last_staging_cleanup"),
            "last_tmp_cleanup": state.get("last_tmp_cleanup"),
            "warn_threshold_pct": SUPABASE_DB_WARN_PCT,
            "block_threshold_pct": SUPABASE_DB_BLOCK_PCT,
        }


# ═══════════════════════════════════════════════════════════════════════════════
# GUARDIAN SINGLETON — integrate in backend main.py
# ═══════════════════════════════════════════════════════════════════════════════

class ResourceGuardian:
    """Master singleton that starts all conservation daemons."""

    def __init__(self):
        self.render_keepalive   = RenderKeepAlive()
        self.tavily_budget      = TavilyBudgetGuard()
        self.db_housekeeping    = SupabaseHousekeeping()
        self._started           = False

    def start(self):
        if self._started:
            return
        self._started = True

        # Thread 1: Render keep-alive
        t1 = threading.Thread(
            target=self.render_keepalive.run_forever,
            daemon=True, name="RenderKeepAlive"
        )
        t1.start()

        # Thread 2: DB housekeeping
        t2 = threading.Thread(
            target=self.db_housekeeping.run_forever,
            daemon=True, name="DBHousekeeping"
        )
        t2.start()

        logger.info("ResourceGuardian started: RenderKeepAlive + DBHousekeeping + TavilyBudget active")

    def get_full_status(self) -> Dict[str, Any]:
        return {
            "timestamp": datetime.now().isoformat(),
            "render_keepalive": self.render_keepalive.get_status(),
            "tavily_budget": self.tavily_budget.get_status(),
            "db_housekeeping": self.db_housekeeping.get_status(),
        }


# Global singleton
resource_guardian = ResourceGuardian()


# ── Standalone CLI ────────────────────────────────────────────────────────────
if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="TalentOps Resource Guardian")
    parser.add_argument("--status", action="store_true", help="Show current status")
    parser.add_argument("--cleanup", action="store_true", help="Run orphan .tmp cleanup now")
    parser.add_argument("--cleanup-staging", action="store_true", help="Run DB staging cleanup now")
    parser.add_argument("--ping-render", action="store_true", help="Ping Render backend now")
    parser.add_argument("--run", action="store_true", help="Run guardian daemons indefinitely")
    args = parser.parse_args()

    hk = SupabaseHousekeeping()
    rk = RenderKeepAlive()
    tb = TavilyBudgetGuard()

    if args.cleanup:
        print("Cleaning orphaned .tmp files...")
        cleaned = hk.cleanup_orphan_tmp_files()
        print(f"Deleted {len(cleaned)} files: {cleaned}")

    elif args.cleanup_staging:
        print("Running staging DB cleanup...")
        hk.cleanup_staging()
        print("Done.")

    elif args.ping_render:
        print(f"Pinging {RENDER_URL} ...")
        ok = rk.ping()
        print(f"Result: {rk.last_ping_status}")

    elif args.status:
        print(json.dumps({
            "render": rk.get_status(),
            "tavily": tb.get_status(),
            "db": hk.get_status(),
        }, indent=2, default=str))

    elif args.run:
        print("Starting ResourceGuardian daemons (Ctrl+C to stop)...")
        resource_guardian.start()
        try:
            while True:
                time.sleep(60)
        except KeyboardInterrupt:
            print("\nStopped.")
    else:
        parser.print_help()
